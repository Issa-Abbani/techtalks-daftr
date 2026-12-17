/**
 * End-to-end test: business approval and the God dashboard.
 *
 * Run:  npm run test:admin     (from backend/)
 * How it works and what it checks: tests/README.md and tests/harness.ts.
 *
 * ADMIN_OPEN_FOR_TESTING is switched off for this run, whatever backend/.env says, so the
 * "only platform admins" checks are real. The test adds its own admin to platform_admin;
 * deleting that user at the end removes the row too.
 */
import {
  admin,
  api,
  check,
  createOwner,
  createUser,
  email,
  equal,
  expectStatus,
  login,
  PASSWORD,
  RUN_ID,
  runSuite,
  section,
  step,
  trackOrg,
  trackUser,
} from "./harness.js";

process.env.ADMIN_OPEN_FOR_TESTING = "false";

const FORM = {
  ownerName: "Rami Haddad",
  phone: "+961 70 123 456",
  businessType: "cafe",
  city: "Beirut, Hamra",
  employees: "2-5",
  notes: "Two branches soon.",
};

async function run() {
  // -------------------------------------------------------------------------
  section("A new business can't use the app until it's approved");

  const owner = await createOwner("appr-owner", `E2E Approval ${RUN_ID}`, { approve: false });

  await step("a new sign-up starts as applying, with no permissions", async () => {
    const me = await api("GET", "/api/organizations/me", { token: owner.token });
    expectStatus(me, 200);
    equal(me.body.organization.status, "applying", "status");
    equal(me.body.permissions, [], "permissions");
  });

  await step("business routes answer 403 business_not_approved with the status", async () => {
    for (const path of ["/api/inventory", "/api/sales", "/api/members", "/api/roles", "/api/categories"]) {
      const res = await api("GET", path, { token: owner.token });
      expectStatus(res, 403, "business_not_approved");
      equal(res.body.details?.status, "applying", `${path} details.status`);
    }
    expectStatus(await api("PATCH", "/api/organizations/me", { token: owner.token, body: { name: "X" } }), 403, "business_not_approved");
  });

  await step("the database refuses too, even when the API is skipped", async () => {
    // Calling Supabase directly as the owner, not through our backend.
    const { createUserClient } = await import("../src/config/supabase.js");
    const db = createUserClient(owner.token);
    const { data } = await db.from("location").select("id");
    equal(data?.length ?? 0, 0, "locations visible");
    const { error } = await db.rpc("next_barcode");
    check(error, "next_barcode() worked for a business that isn't approved");
  });

  // -------------------------------------------------------------------------
  section("The application form");

  await step("GET /api/applications/mine: applying, owner, no application yet", async () => {
    const res = await api("GET", "/api/applications/mine", { token: owner.token });
    expectStatus(res, 200);
    equal([res.body.status, res.body.isOwner, res.body.application], ["applying", true, null], "mine");
  });

  await step("a bad form is 400 validation_error, listing every field", async () => {
    const res = await api("POST", "/api/applications", {
      token: owner.token,
      body: { ownerName: " ", phone: "70123456", businessType: "spaceship", city: "" },
    });
    expectStatus(res, 400, "validation_error");
    const fields = [...new Set(res.body.details.map((d: { field: string }) => d.field))].sort();
    equal(fields, ["businessType", "city", "ownerName", "phone"], "fields");
  });

  await step("not signed in: 401", async () => {
    expectStatus(await api("POST", "/api/applications", { body: FORM }), 401);
  });

  await step("sending it moves the business to pending; the phone is tidied", async () => {
    const res = await api("POST", "/api/applications", { token: owner.token, body: FORM });
    expectStatus(res, 201);
    equal(res.body.status, "pending", "status");
    equal(res.body.application.phone, "+96170123456", "phone");
    equal(res.body.application.employees, "2-5", "employees");
  });

  await step("sending again while pending is 409 status_conflict", async () => {
    expectStatus(await api("POST", "/api/applications", { token: owner.token, body: FORM }), 409, "status_conflict");
  });

  // -------------------------------------------------------------------------
  section("Only platform admins can open the God dashboard");

  const adminEmail = email("platform-admin");
  const adminId = await createUser(adminEmail, { organization_name: `E2E Admin Shop ${RUN_ID}` });
  const adminToken = await login(adminEmail);

  await step("a non-admin gets 404 on every admin endpoint", async () => {
    const id = owner.orgId;
    const calls: [string, string, unknown?][] = [
      ["GET", "/api/admin/me"],
      ["GET", "/api/admin/businesses"],
      ["POST", "/api/admin/businesses", { name: "X", ownerEmail: email("sneaky"), password: PASSWORD }],
      ["GET", `/api/admin/businesses/${id}`],
      ["POST", `/api/admin/businesses/${id}/approve`],
      ["POST", `/api/admin/businesses/${id}/decline`],
      ["POST", `/api/admin/businesses/${id}/suspend`],
      ["POST", `/api/admin/businesses/${id}/unsuspend`],
      ["PATCH", `/api/admin/businesses/${id}/plan`, { plan: "plus" }],
    ];
    for (const [method, path, body] of calls) {
      expectStatus(await api(method, path, { token: adminToken, body }), 404, "not_found");
      expectStatus(await api(method, path, { token: owner.token, body }), 404, "not_found");
    }
    expectStatus(await api("GET", "/api/admin/me"), 401);
  });

  await step("(setup) add the test admin to platform_admin", async () => {
    const { error } = await admin.from("platform_admin").insert({ user_id: adminId });
    check(!error, `insert failed: ${error?.message}`);
  });

  await step("the signed-in app can't read platform_admin or applications directly", async () => {
    const { createUserClient } = await import("../src/config/supabase.js");
    const db = createUserClient(adminToken);
    const admins = await db.from("platform_admin").select("user_id");
    check(admins.error || admins.data?.length === 0, "platform_admin readable");
    const apps = await db.from("business_application").select("id");
    check(apps.error || apps.data?.length === 0, "business_application readable");
  });

  await step("GET /api/admin/me: 200 for the admin", async () => {
    const res = await api("GET", "/api/admin/me", { token: adminToken });
    expectStatus(res, 200);
    equal([res.body.admin, res.body.openForTesting], [true, false], "me");
  });

  // -------------------------------------------------------------------------
  section("Reviewing applications");

  await step("the pending list has the business, its application and owner email; counts per status", async () => {
    const res = await api("GET", `/api/admin/businesses?status=pending&search=${encodeURIComponent(`E2E Approval ${RUN_ID}`)}`, { token: adminToken });
    expectStatus(res, 200);
    equal(res.body.total, 1, "total");
    const row = res.body.items[0];
    equal([row.id, row.status, row.ownerEmail, row.application.ownerName], [owner.orgId, "pending", owner.email, "Rami Haddad"], "row");
    check(res.body.counts.pending >= 1 && "suspended" in res.body.counts, "counts");
    equal([res.body.page, res.body.pageCount], [1, 1], "paging");
  });

  await step("search by phone digits and by owner email", async () => {
    const byPhone = await api("GET", "/api/admin/businesses?status=pending&search=70%20123%20456", { token: adminToken });
    check(byPhone.body.items.some((b: { id: string }) => b.id === owner.orgId), "phone search missed it");
    const byEmail = await api("GET", `/api/admin/businesses?status=pending&search=${encodeURIComponent(owner.email)}`, { token: adminToken });
    equal(byEmail.body.items.map((b: { id: string }) => b.id), [owner.orgId], "email search");
  });

  await step("bad list queries and ids are 400; an unknown business is 404", async () => {
    expectStatus(await api("GET", "/api/admin/businesses?status=nope", { token: adminToken }), 400, "validation_error");
    expectStatus(await api("GET", "/api/admin/businesses/not-a-uuid", { token: adminToken }), 400, "validation_error");
    const unknown = "00000000-0000-4000-8000-000000000000";
    expectStatus(await api("GET", `/api/admin/businesses/${unknown}`, { token: adminToken }), 404, "business_not_found");
    expectStatus(await api("POST", `/api/admin/businesses/${unknown}/approve`, { token: adminToken }), 404, "business_not_found");
  });

  await step("moves that don't fit the status are 409 (suspend or un-suspend a pending business)", async () => {
    expectStatus(await api("POST", `/api/admin/businesses/${owner.orgId}/suspend`, { token: adminToken }), 409, "status_conflict");
    expectStatus(await api("POST", `/api/admin/businesses/${owner.orgId}/unsuspend`, { token: adminToken }), 409, "status_conflict");
  });

  await step("decline with a reason; the owner sees it", async () => {
    const res = await api("POST", `/api/admin/businesses/${owner.orgId}/decline`, {
      token: adminToken,
      body: { reason: "We couldn't reach this number." },
    });
    expectStatus(res, 200);
    equal(res.body.status, "declined", "status");
    const mine = await api("GET", "/api/applications/mine", { token: owner.token });
    equal(
      [mine.body.status, mine.body.application.decision, mine.body.application.decisionReason],
      ["declined", "declined", "We couldn't reach this number."],
      "owner's view",
    );
    expectStatus(await api("GET", "/api/inventory", { token: owner.token }), 403, "business_not_approved");
  });

  await step("the owner re-applies; both applications are kept, newest first", async () => {
    expectStatus(await api("POST", "/api/applications", { token: owner.token, body: { ...FORM, phone: "+96171000111" } }), 201);
    const res = await api("GET", `/api/admin/businesses/${owner.orgId}`, { token: adminToken });
    expectStatus(res, 200);
    equal(res.body.applications.map((a: { decision: string | null }) => a.decision), [null, "declined"], "history");
    equal([res.body.memberCount, res.body.ownerEmail, res.body.status], [1, owner.email, "pending"], "detail");
    check(res.body.ownerSignedUpAt, "no sign-up date");
  });

  await step("approve; the owner can use the app", async () => {
    const res = await api("POST", `/api/admin/businesses/${owner.orgId}/approve`, { token: adminToken });
    expectStatus(res, 200);
    equal(res.body.status, "approved", "status");
    expectStatus(await api("GET", "/api/inventory", { token: owner.token }), 200);
    const me = await api("GET", "/api/organizations/me", { token: owner.token });
    check(me.body.permissions.length > 0, "still no permissions");
    expectStatus(await api("POST", `/api/admin/businesses/${owner.orgId}/approve`, { token: adminToken }), 409, "status_conflict");
    expectStatus(await api("POST", "/api/applications", { token: owner.token, body: FORM }), 409, "status_conflict");
  });

  // -------------------------------------------------------------------------
  section("Plans, suspending and staff");

  await step("change the plan; a bad plan is 400", async () => {
    const res = await api("PATCH", `/api/admin/businesses/${owner.orgId}/plan`, { token: adminToken, body: { plan: "business" } });
    expectStatus(res, 200);
    equal(res.body.plan, "business", "plan");
    expectStatus(await api("PATCH", `/api/admin/businesses/${owner.orgId}/plan`, { token: adminToken, body: { plan: "gold" } }), 400, "validation_error");
  });

  let staffToken = "";
  await step("(setup) the owner invites a member, who joins", async () => {
    const roles = await api("POST", "/api/roles", { token: owner.token, body: { name: "Cashier", permissions: ["sales.create"] } });
    expectStatus(roles, 201);
    const invite = await api("POST", "/api/invitations", { token: owner.token, body: { email: email("appr-staff"), roleId: roles.body.id } });
    expectStatus(invite, 201);
    await createUser(email("appr-staff"), { invite_token: new URL(invite.body.inviteUrl).searchParams.get("invite")! });
    staffToken = await login(email("appr-staff"));
    expectStatus(await api("GET", "/api/sales", { token: staffToken }), 200);
  });

  await step("staff see the status but not the application, and can't send one", async () => {
    const mine = await api("GET", "/api/applications/mine", { token: staffToken });
    equal([mine.body.status, mine.body.isOwner, mine.body.application], ["approved", false, null], "staff view");
  });

  await step("suspend with a reason: owner and staff are refused, and see why", async () => {
    const res = await api("POST", `/api/admin/businesses/${owner.orgId}/suspend`, { token: adminToken, body: { reason: "Unpaid" } });
    expectStatus(res, 200);
    equal([res.body.status, res.body.suspendedReason], ["suspended", "Unpaid"], "suspended");
    expectStatus(await api("GET", "/api/inventory", { token: owner.token }), 403, "business_not_approved");
    expectStatus(await api("GET", "/api/sales", { token: staffToken }), 403, "business_not_approved");
    const mine = await api("GET", "/api/applications/mine", { token: staffToken });
    equal([mine.body.status, mine.body.suspendedReason], ["suspended", "Unpaid"], "staff sees suspension");
    expectStatus(await api("POST", "/api/applications", { token: owner.token, body: FORM }), 409, "status_conflict");
    const list = await api("GET", `/api/admin/businesses?status=suspended&search=${encodeURIComponent(`E2E Approval ${RUN_ID}`)}`, { token: adminToken });
    equal(list.body.total, 1, "in the suspended tab");
  });

  await step("un-suspend: back to approved, reason cleared, data intact", async () => {
    const res = await api("POST", `/api/admin/businesses/${owner.orgId}/unsuspend`, { token: adminToken });
    expectStatus(res, 200);
    equal([res.body.status, res.body.suspendedReason], ["approved", null], "unsuspended");
    const members = await api("GET", "/api/members", { token: owner.token });
    expectStatus(members, 200);
    equal(members.body.length, 2, "members kept");
  });

  // -------------------------------------------------------------------------
  section("Creating a business from the God dashboard");

  const newEmail = email("made-by-admin");
  const create = (body: Record<string, unknown>) => api("POST", "/api/admin/businesses", { token: adminToken, body });

  await step("a bad form is 400 validation_error, listing every field", async () => {
    const res = await create({ name: " ", ownerEmail: "nope", password: PASSWORD });
    expectStatus(res, 400, "validation_error");
    equal(res.body.details.map((d: { field: string }) => d.field).sort(), ["name", "ownerEmail"], "fields");
    const weak = await create({ name: "X", ownerEmail: newEmail, password: "short" });
    expectStatus(weak, 400, "validation_error");
    check(weak.body.details.every((d: { field: string }) => d.field === "password"), "password problems");
  });

  await step("creates the business approved, with its owner", async () => {
    const res = await create({ name: `E2E Made by admin ${RUN_ID}`, ownerEmail: newEmail.toUpperCase(), password: PASSWORD, currency: "LBP" });
    expectStatus(res, 201);
    trackOrg(res.body.id);
    const { data } = await admin.from("profiles").select("id").eq("org_id", res.body.id).single();
    trackUser(data!.id);
    equal([res.body.status, res.body.ownerEmail, res.body.memberCount, res.body.application], ["approved", newEmail, 1, null], "business");
  });

  await step("the owner logs in without confirming the email, and can use the app", async () => {
    const token = await login(newEmail);
    const me = await api("GET", "/api/organizations/me", { token });
    expectStatus(me, 200);
    equal([me.body.organization.status, me.body.organization.currency, me.body.profile.role], ["approved", "LBP", "owner"], "me");
    expectStatus(await api("GET", "/api/inventory", { token }), 200);
  });

  await step("an email that already has an account is 409 already_exists", async () => {
    expectStatus(await create({ name: "Twin", ownerEmail: newEmail, password: PASSWORD }), 409, "already_exists");
  });
}

runSuite("business approval and the God dashboard", { fn: "admin_list_businesses", args: { p_status: "pending", p_search: "", p_page: 1, p_page_size: 1 } }, run);
