/**
 * End-to-end test: subscriptions with manual payments (Part 2).
 *
 * Run:  npm run test:subscriptions     (from backend/)
 * How it works and what it checks: tests/README.md and tests/harness.ts.
 *
 * A platform admin records payments in the God dashboard; they set the plan and the date it's
 * paid until. Once that date passes the business is on Starter again (its data is kept).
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
  RUN_ID,
  runSuite,
  section,
  step,
} from "./harness.js";

process.env.ADMIN_OPEN_FOR_TESTING = "false";

const today = () => new Date().toISOString().slice(0, 10);
/** The last day `months` months from `start` pays for (same rule as the database). */
function periodEnd(start: string, months: number) {
  const d = new Date(`${start}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const PAYMENT = { plan: "business", months: 1, amount: 20, currency: "USD", method: "omt", reference: " OMT-123 ", note: "Paid at the shop" };

async function run() {
  section("Setup");

  const owner = await createOwner("subs-owner", `E2E Subscriptions ${RUN_ID}`);
  const adminEmail = email("subs-admin");
  const adminId = await createUser(adminEmail, { organization_name: `E2E Subs Admin ${RUN_ID}` });
  const adminToken = await login(adminEmail);
  const pay = (body: unknown) => api("POST", `/api/admin/businesses/${owner.orgId}/payments`, { token: adminToken, body });

  await step("a non-admin gets 404 from the payment endpoints", async () => {
    expectStatus(await pay(PAYMENT), 404, "not_found");
    expectStatus(await api("GET", "/api/admin/expiring", { token: adminToken }), 404, "not_found");
    expectStatus(await api("POST", `/api/admin/businesses/${owner.orgId}/payments`, { token: owner.token, body: PAYMENT }), 404, "not_found");
  });

  await step("(setup) add the test admin to platform_admin", async () => {
    const { error } = await admin.from("platform_admin").insert({ user_id: adminId });
    check(!error, `insert failed: ${error?.message}`);
  });

  await step("a new business is on Starter with no end date", async () => {
    const me = await api("GET", "/api/organizations/me", { token: owner.token });
    equal([me.body.organization.plan, me.body.organization.paidPlan, me.body.organization.paidUntil], ["starter", "starter", null], "plan");
  });

  // -------------------------------------------------------------------------
  section("Recording payments");

  await step("a bad payment is 400 validation_error, listing each field", async () => {
    const res = await pay({ plan: "starter", months: 0, amount: -1, currency: "EUR", method: "bitcoin", paidOn: "14/12/2026" });
    expectStatus(res, 400, "validation_error");
    const fields = new Set((res.body.details as { field: string }[]).map((d) => d.field));
    equal([...fields].sort(), ["amount", "currency", "method", "months", "paidOn", "plan"], "fields");
    expectStatus(await pay({ ...PAYMENT, amount: 1.234 }), 400, "validation_error");
  });

  await step("a payment date in the future is 400; an unknown business is 404", async () => {
    expectStatus(await pay({ ...PAYMENT, paidOn: "2999-01-01" }), 400, "invalid_date");
    const res = await api("POST", "/api/admin/businesses/00000000-0000-4000-8000-000000000000/payments", { token: adminToken, body: PAYMENT });
    expectStatus(res, 404, "business_not_found");
  });

  let first = "";
  await step("3 months of Business: plan and paid-until date set, from today", async () => {
    const res = await pay({ ...PAYMENT, months: 3 });
    expectStatus(res, 201);
    const p = res.body.payments[0];
    first = p.id;
    equal([res.body.plan, res.body.paidUntil], ["business", periodEnd(today(), 3)], "business");
    equal([p.periodStart, p.periodEnd, p.reference, p.note, p.recordedBy, p.voided], [today(), periodEnd(today(), 3), "OMT-123", "Paid at the shop", adminEmail, false], "payment");
    const me = await api("GET", "/api/organizations/me", { token: owner.token });
    equal([me.body.organization.plan, me.body.organization.paidUntil], ["business", periodEnd(today(), 3)], "owner sees it");
  });

  let second = "";
  await step("paying early for the same plan adds the month after the current end", async () => {
    const res = await pay(PAYMENT);
    expectStatus(res, 201);
    const start = nextDay(periodEnd(today(), 3));
    second = res.body.payments[0].id;
    equal([res.body.payments[0].periodStart, res.body.paidUntil], [start, periodEnd(start, 1)], "extended");
  });

  await step("the owner sees the payments, without the admin's note; staff can't", async () => {
    const res = await api("GET", "/api/organizations/me/payments", { token: owner.token });
    expectStatus(res, 200);
    equal(res.body.items.length, 2, "count");
    check(!("note" in res.body.items[0]) && !("recordedBy" in res.body.items[0]), "admin fields leaked");
    const roles = await api("POST", "/api/roles", { token: owner.token, body: { name: "Cashier", permissions: ["sales.create"] } });
    const invite = await api("POST", "/api/invitations", { token: owner.token, body: { email: email("subs-staff"), roleId: roles.body.id } });
    await createUser(email("subs-staff"), { invite_token: new URL(invite.body.inviteUrl).searchParams.get("invite")! });
    const staff = await login(email("subs-staff"));
    expectStatus(await api("GET", "/api/organizations/me/payments", { token: staff }), 403, "owner_only");
  });

  await step("the signed-in app can't read payments or call the admin functions directly", async () => {
    const { createUserClient } = await import("../src/config/supabase.js");
    const db = createUserClient(owner.token);
    const rows = await db.from("subscription_payment").select("id");
    check(rows.error || rows.data?.length === 0, "subscription_payment readable");
    const rpc = await db.rpc("admin_set_plan", { p_org: owner.orgId, p_plan: "plus" });
    check(rpc.error, "admin_set_plan callable");
  });

  // -------------------------------------------------------------------------
  section("Voiding, expiry and setting a plan by hand");

  await step("only the latest payment can be voided; then the date goes back", async () => {
    const voidIt = (id: string) => api("POST", `/api/admin/businesses/${owner.orgId}/payments/${id}/void`, { token: adminToken, body: { reason: "Typed twice" } });
    expectStatus(await voidIt(first), 409, "status_conflict");
    expectStatus(await voidIt("00000000-0000-4000-8000-000000000000"), 404, "payment_not_found");
    const res = await voidIt(second);
    expectStatus(res, 200);
    equal([res.body.paidUntil, res.body.payments[0].voided, res.body.payments[0].voidReason], [periodEnd(today(), 3), true, "Typed twice"], "voided");
  });

  await step("when the date passes: Starter again, listed as expiring, data kept", async () => {
    // Move the date back instead of waiting.
    const { error } = await admin.from("organization").update({ paid_until: "2020-01-01" }).eq("id", owner.orgId);
    check(!error, error?.message ?? "");
    const me = await api("GET", "/api/organizations/me", { token: owner.token });
    equal([me.body.organization.plan, me.body.organization.paidPlan], ["starter", "business"], "expired");
    const members = await api("GET", "/api/members", { token: owner.token });
    equal(members.body.length, 2, "members kept");
    await admin.from("organization").update({ paid_until: new Date(Date.now() - 86_400_000 * 3).toISOString().slice(0, 10) }).eq("id", owner.orgId);
    const exp = await api("GET", "/api/admin/expiring?days=7", { token: adminToken });
    expectStatus(exp, 200);
    check((exp.body.items as { id: string }[]).some((b) => b.id === owner.orgId), "not in the expiring list");
  });

  await step("paying after it ended starts today", async () => {
    const res = await pay(PAYMENT);
    equal([res.body.plan, res.body.payments[0].periodStart], ["business", today()], "today");
  });

  await step("setting the plan by hand clears the end date; a bad plan is 400", async () => {
    const res = await api("PATCH", `/api/admin/businesses/${owner.orgId}/plan`, { token: adminToken, body: { plan: "plus" } });
    expectStatus(res, 200);
    equal([res.body.plan, res.body.paidUntil], ["plus", null], "comped");
    expectStatus(await api("PATCH", `/api/admin/businesses/${owner.orgId}/plan`, { token: adminToken, body: { plan: "gold" } }), 400, "validation_error");
  });
}

runSuite("subscriptions and manual payments", { fn: "admin_expiring", args: { p_days: 7 } }, run);
