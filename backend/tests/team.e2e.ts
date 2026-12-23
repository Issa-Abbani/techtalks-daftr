/**
 * End-to-end test: organizations, roles, members and invitations.
 *
 * Run:  npm run test:team     (from backend/)
 * How it works and what it checks: tests/README.md and tests/harness.ts.
 */
import { PERMISSIONS } from "../src/lib/context.js";
import {
  admin,
  api,
  check,
  createOwner,
  createUser,
  email,
  equal,
  expectStatus,
  forgetUser,
  login,
  PASSWORD,
  RUN_ID,
  runSuite,
  section,
  step,
  trackOrg,
} from "./harness.js";

async function run() {
  // -------------------------------------------------------------------------
  section("Requests that need no account");

  await step("unknown route returns 404 JSON", async () => {
    expectStatus(await api("GET", "/api/does-not-exist"), 404, "not_found");
  });

  await step("protected route without a token returns 401", async () => {
    expectStatus(await api("GET", "/api/members"), 401);
  });

  await step("protected route with a bad token returns 401", async () => {
    expectStatus(await api("GET", "/api/roles", { token: "not-a-real-token" }), 401);
  });

  await step("invalid JSON body returns 400", async () => {
    expectStatus(await api("POST", "/api/auth/signup", { rawBody: "{bad" }), 400, "invalid_json");
  });

  await step("sign-up with a bad email and short password lists both problems", async () => {
    const res = await api("POST", "/api/auth/signup", { body: { email: "nope", password: "short", organizationName: "X" } });
    // "short" breaks several password rules; each is listed, all under the password field.
    expectStatus(res, 400, "validation_error");
    const fields = [...new Set(res.body.details.map((d: { field: string }) => d.field))].sort();
    equal(fields, ["email", "password"], "fields with errors");
  });

  await step("sign-up without a business name or invite token returns 400", async () => {
    const res = await api("POST", "/api/auth/signup", { body: { email: email("nobody"), password: PASSWORD } });
    expectStatus(res, 400, "validation_error");
  });

  await step("looking up an unknown invite token returns 404", async () => {
    expectStatus(await api("POST", "/api/invitations/lookup", { body: { token: "does-not-exist" } }), 404, "invitation_invalid");
  });

  await step("sign-up with an unknown invite token returns 404 and creates nothing", async () => {
    const res = await api("POST", "/api/auth/signup", { body: { email: email("nobody"), password: PASSWORD, inviteToken: "nope" } });
    expectStatus(res, 404, "invitation_invalid");
  });

  await step("login with a wrong password returns 401", async () => {
    expectStatus(await api("POST", "/api/auth/login", { body: { email: email("nobody"), password: "wrong" } }), 401);
  });

  // -------------------------------------------------------------------------
  section("Owner creates a business");

  const ownerEmail = email("owner");
  const orgName = `E2E Shop ${RUN_ID}`;
  let ownerId = "";
  let ownerToken = "";
  let orgId = "";

  await step("sign up with a business name", async () => {
    ownerId = await createUser(ownerEmail, { organization_name: orgName });
  });

  await step("log in", async () => {
    ownerToken = await login(ownerEmail);
  });

  await step("POST /api/auth/refresh swaps a refresh token for a new session, once", async () => {
    const loggedIn = await api("POST", "/api/auth/login", { body: { email: ownerEmail, password: PASSWORD } });
    expectStatus(loggedIn, 200);
    const refreshToken = loggedIn.body.session.refresh_token;
    const res = await api("POST", "/api/auth/refresh", { body: { refreshToken } });
    expectStatus(res, 200);
    check(res.body.session?.access_token && res.body.session.refresh_token !== refreshToken, "no new session");
    expectStatus(await api("GET", "/api/organizations/me", { token: res.body.session.access_token }), 200);
    expectStatus(await api("POST", "/api/auth/refresh", { body: { refreshToken: "not-a-token" } }), 401, "session_expired");
    expectStatus(await api("POST", "/api/auth/refresh", { body: {} }), 400, "validation_error");
  });

  await step("POST /api/auth/logout ends that session: its refresh token stops working", async () => {
    const loggedIn = await api("POST", "/api/auth/login", { body: { email: ownerEmail, password: PASSWORD } });
    expectStatus(loggedIn, 200);
    const { access_token: accessToken, refresh_token: refreshToken } = loggedIn.body.session;
    expectStatus(await api("POST", "/api/auth/logout", { token: accessToken }), 204);
    expectStatus(await api("POST", "/api/auth/refresh", { body: { refreshToken } }), 401, "session_expired");
    expectStatus(await api("POST", "/api/auth/logout"), 401);
    // Other sessions (the one the rest of this run uses) carry on.
    expectStatus(await api("GET", "/api/organizations/me", { token: ownerToken }), 200);
  });

  await step("bad reset requests are 400; a normal login session can't reset a password", async () => {
    expectStatus(await api("POST", "/api/auth/resend-verification", { body: { email: "not-an-email" } }), 400, "validation_error");
    expectStatus(await api("PATCH", "/api/auth/reset-password", { body: { access_token: "not-a-real-token", newPassword: "Another-Pass-2026" } }), 400, "reset_invalid");
    expectStatus(await api("PATCH", "/api/auth/reset-password", { body: { newPassword: "Another-Pass-2026" } }), 400);
    // A weak new password is refused before the link is even checked.
    expectStatus(await api("PATCH", "/api/auth/reset-password", { body: { access_token: "not-a-real-token", newPassword: "password123" } }), 400, "validation_error");
    // A password login's session didn't come from a reset email.
    expectStatus(await api("PATCH", "/api/auth/reset-password", { body: { access_token: ownerToken, newPassword: "Another-Pass-2026" } }), 400, "reset_invalid");
    // The password is unchanged.
    expectStatus(await api("POST", "/api/auth/login", { body: { email: ownerEmail, password: PASSWORD } }), 200);
  });

  await step("the reset email's link sets a new password once, then its session ends", async () => {
    const resetter = await createOwner("reset", `E2E Reset ${RUN_ID}`);
    // The link Supabase's built-in reset email contains; opening it redirects with the session after the "#".
    const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email: resetter.email });
    check(!error && data.properties?.action_link, `could not make a reset link: ${error?.message}`);
    const opened = await fetch(data.properties.action_link, { redirect: "manual" });
    const landing = new URL(opened.headers.get("location") ?? "", "http://x");
    const fragment = new URLSearchParams(landing.hash.slice(1));
    equal(fragment.get("type"), "recovery", "type after the #");
    const recoveryToken = fragment.get("access_token");
    check(recoveryToken, `no session after the #: ${landing.hash.slice(0, 40)}`);

    const newPassword = "Another-Pass-2026";
    expectStatus(await api("PATCH", "/api/auth/reset-password", { body: { access_token: recoveryToken, newPassword } }), 200);
    expectStatus(await api("POST", "/api/auth/login", { body: { email: resetter.email, password: newPassword } }), 200);
    expectStatus(await api("POST", "/api/auth/login", { body: { email: resetter.email, password: PASSWORD } }), 401);
    // The link's session ended, so it can't set the password again.
    expectStatus(await api("PATCH", "/api/auth/reset-password", { body: { access_token: recoveryToken, newPassword: "Third-Pass-2026" } }), 400, "reset_invalid");
  });

  await step("GET /api/organizations/me shows the business, owner role and every permission", async () => {
    const res = await api("GET", "/api/organizations/me", { token: ownerToken });
    expectStatus(res, 200);
    orgId = res.body.organization.id;
    trackOrg(orgId);
    equal(res.body.organization.name, orgName, "business name");
    equal(res.body.organization.plan, "starter", "plan");
    equal(res.body.profile.id, ownerId, "profile id");
    equal(res.body.profile.role, "owner", "role");
    equal([...res.body.permissions].sort(), [...PERMISSIONS].sort(), "permissions");
  });

  await step("PATCH /api/organizations/me changes the name and currency", async () => {
    const res = await api("PATCH", "/api/organizations/me", { token: ownerToken, body: { name: `${orgName} Renamed`, currency: "LBP" } });
    expectStatus(res, 200);
    equal(res.body.name, `${orgName} Renamed`, "name");
    equal(res.body.currency, "LBP", "currency");
  });

  await step("PATCH /api/organizations/me saves the description and brand colour, and GET shows them", async () => {
    const res = await api("PATCH", "/api/organizations/me", {
      token: ownerToken,
      body: { description: "  Coffee and pastries.  ", brandColor: "#1d4ed8" },
    });
    expectStatus(res, 200);
    equal(res.body.description, "Coffee and pastries.", "description, trimmed");
    equal(res.body.brandColor, "#1d4ed8", "colour");
    equal(res.body.name, `${orgName} Renamed`, "name unchanged");
    const me = await api("GET", "/api/organizations/me", { token: ownerToken });
    equal(me.body.organization.description, "Coffee and pastries.", "description in /me");
    equal(me.body.organization.brandColor, "#1d4ed8", "colour in /me");
  });

  await step("PATCH /api/organizations/me with an empty description and no colour clears both", async () => {
    const res = await api("PATCH", "/api/organizations/me", { token: ownerToken, body: { description: "", brandColor: null } });
    expectStatus(res, 200);
    equal(res.body.description, null, "description");
    equal(res.body.brandColor, null, "colour");
  });

  await step("PATCH /api/organizations/me with a colour that isn't hex returns 400", async () => {
    expectStatus(await api("PATCH", "/api/organizations/me", { token: ownerToken, body: { brandColor: "teal" } }), 400, "validation_error");
  });

  await step("PATCH /api/organizations/me/profile saves the owner's name, and GET shows it", async () => {
    const before = await api("GET", "/api/organizations/me", { token: ownerToken });
    equal(before.body.profile.name, null, "no name yet");
    const res = await api("PATCH", "/api/organizations/me/profile", { token: ownerToken, body: { name: "  Rana Haddad " } });
    expectStatus(res, 200);
    equal(res.body.name, "Rana Haddad", "name, trimmed");
    const me = await api("GET", "/api/organizations/me", { token: ownerToken });
    equal(me.body.profile.name, "Rana Haddad", "name in /me");
  });

  await step("PATCH /api/organizations/me/profile without a name returns 400", async () => {
    expectStatus(await api("PATCH", "/api/organizations/me/profile", { token: ownerToken, body: { name: " " } }), 400, "validation_error");
  });

  await step("PATCH /api/organizations/me with nothing to change returns 400", async () => {
    expectStatus(await api("PATCH", "/api/organizations/me", { token: ownerToken, body: {} }), 400, "validation_error");
  });

  await step("PATCH /api/organizations/me with an unsupported currency returns 400", async () => {
    expectStatus(await api("PATCH", "/api/organizations/me", { token: ownerToken, body: { currency: "EUR" } }), 400, "validation_error");
  });

  await step("GET /api/permissions lists the 9 permissions", async () => {
    const res = await api("GET", "/api/permissions", { token: ownerToken });
    expectStatus(res, 200);
    check(Array.isArray(res.body), "expected an array");
    equal(res.body.length, PERMISSIONS.length, "number of permissions");
  });

  // -------------------------------------------------------------------------
  section("Roles");

  let cashierId = "";

  await step("POST /api/roles creates a role", async () => {
    const res = await api("POST", "/api/roles", {
      token: ownerToken,
      body: { name: "Cashier", description: "Front counter", permissions: ["sales.create", "products.view"] },
    });
    expectStatus(res, 201);
    cashierId = res.body.id;
    equal(res.body.name, "Cashier", "name");
    equal(res.body.permissions, ["products.view", "sales.create"], "permissions");
    equal(res.body.memberCount, 0, "memberCount");
  });

  await step("a second role with the same name returns 409", async () => {
    const res = await api("POST", "/api/roles", { token: ownerToken, body: { name: "Cashier", permissions: [] } });
    expectStatus(res, 409, "already_exists");
  });

  await step("an unknown permission returns 400", async () => {
    const res = await api("POST", "/api/roles", { token: ownerToken, body: { name: "Bad", permissions: ["launch.rockets"] } });
    expectStatus(res, 400, "validation_error");
  });

  await step("a role without a name returns 400", async () => {
    expectStatus(await api("POST", "/api/roles", { token: ownerToken, body: { name: "  ", permissions: [] } }), 400, "validation_error");
  });

  await step("PUT /api/roles/:id replaces the permission list", async () => {
    const res = await api("PUT", `/api/roles/${cashierId}`, {
      token: ownerToken,
      body: { name: "Cashier", permissions: ["sales.create"] },
    });
    expectStatus(res, 200);
    equal(res.body.permissions, ["sales.create"], "permissions");
  });

  await step("GET /api/roles and GET /api/roles/:id return the role", async () => {
    const list = await api("GET", "/api/roles", { token: ownerToken });
    expectStatus(list, 200);
    check(list.body.some((r: { id: string }) => r.id === cashierId), "Cashier missing from the list");
    const one = await api("GET", `/api/roles/${cashierId}`, { token: ownerToken });
    expectStatus(one, 200);
    equal(one.body.name, "Cashier", "name");
  });

  await step("GET /api/roles/:id with a malformed id returns 400", async () => {
    expectStatus(await api("GET", "/api/roles/not-a-uuid", { token: ownerToken }), 400, "validation_error");
  });

  await step("GET /api/roles/:id for a role that doesn't exist returns 404", async () => {
    expectStatus(await api("GET", "/api/roles/00000000-0000-4000-8000-000000000000", { token: ownerToken }), 404, "role_not_found");
  });

  // -------------------------------------------------------------------------
  section("Invitations and plan limits");

  const employeeEmail = email("employee");
  let inviteToken = "";
  let invitationId = "";

  await step("starter plan: inviting anyone returns 402 (the owner fills the 1 seat)", async () => {
    const res = await api("POST", "/api/invitations", { token: ownerToken, body: { email: employeeEmail, roleId: cashierId } });
    expectStatus(res, 402);
  });

  await step("(setup) move the business to the business plan, 3 seats", async () => {
    // Plans change through billing, which the API doesn't expose, so use the admin key.
    const { error } = await admin.from("organization").update({ plan: "business" }).eq("id", orgId);
    check(!error, `could not change the plan: ${error?.message}`);
  });

  await step("an invitation with a malformed email returns 400", async () => {
    const res = await api("POST", "/api/invitations", { token: ownerToken, body: { email: "nope", roleId: cashierId } });
    expectStatus(res, 400, "validation_error");
  });

  await step("POST /api/invitations returns the invitation and its link", async () => {
    const res = await api("POST", "/api/invitations", {
      token: ownerToken,
      body: { email: employeeEmail.toUpperCase(), roleId: cashierId }, // emails are stored lowercased
    });
    expectStatus(res, 201);
    invitationId = res.body.invitation.id;
    equal(res.body.invitation.email, employeeEmail, "email");
    equal(res.body.invitation.role?.name, "Cashier", "role");
    const url = new URL(res.body.inviteUrl);
    check(url.pathname === "/signup", `unexpected link path ${url.pathname}`);
    inviteToken = url.searchParams.get("invite") ?? "";
    check(inviteToken, "link has no invite token");
  });

  await step("GET /api/invitations lists it", async () => {
    const res = await api("GET", "/api/invitations", { token: ownerToken });
    expectStatus(res, 200);
    check(res.body.some((i: { id: string }) => i.id === invitationId), "invitation missing from the list");
  });

  await step("POST /api/invitations/lookup tells the sign-up page who it's for", async () => {
    const res = await api("POST", "/api/invitations/lookup", { body: { token: inviteToken } });
    expectStatus(res, 200);
    equal(res.body.email, employeeEmail, "email");
    equal(res.body.organizationName, `${orgName} Renamed`, "business");
    equal(res.body.roleName, "Cashier", "role");
  });

  await step("sign-up with the invite token but a different email returns 400", async () => {
    const res = await api("POST", "/api/auth/signup", { body: { email: email("intruder"), password: PASSWORD, inviteToken } });
    expectStatus(res, 400, "invitation_email_mismatch");
  });

  // -------------------------------------------------------------------------
  section("Employee joins");

  let employeeId = "";
  let employeeToken = "";

  await step("sign up with the invite token", async () => {
    employeeId = await createUser(employeeEmail, { invite_token: inviteToken });
  });

  await step("log in", async () => {
    employeeToken = await login(employeeEmail);
  });

  await step("GET /api/organizations/me shows the same business and only the Cashier permissions", async () => {
    const res = await api("GET", "/api/organizations/me", { token: employeeToken });
    expectStatus(res, 200);
    equal(res.body.organization.id, orgId, "business");
    equal(res.body.profile.role, "member", "role");
    equal(res.body.profile.roleName, "Cashier", "role name");
    equal(res.body.permissions, ["sales.create"], "permissions");
  });

  await step("the invite link can't be used again", async () => {
    expectStatus(await api("POST", "/api/invitations/lookup", { body: { token: inviteToken } }), 404, "invitation_invalid");
  });

  await step("the accepted invitation is no longer listed", async () => {
    const res = await api("GET", "/api/invitations", { token: ownerToken });
    expectStatus(res, 200);
    check(!res.body.some((i: { id: string }) => i.id === invitationId), "accepted invitation still listed");
  });

  await step("GET /api/members lists the owner first, then the employee", async () => {
    const res = await api("GET", "/api/members", { token: ownerToken });
    expectStatus(res, 200);
    equal(res.body.map((m: { id: string }) => m.id), [ownerId, employeeId], "member ids");
    equal(res.body[1].role?.name, "Cashier", "employee role");
  });

  await step("the employee can see the members and roles", async () => {
    expectStatus(await api("GET", "/api/members", { token: employeeToken }), 200);
    expectStatus(await api("GET", "/api/roles", { token: employeeToken }), 200);
  });

  // -------------------------------------------------------------------------
  section("What the employee can't do");

  await step("create a role: 403", async () => {
    const res = await api("POST", "/api/roles", { token: employeeToken, body: { name: "Boss", permissions: ["members.manage"] } });
    expectStatus(res, 403, "forbidden");
  });

  await step("give themselves another role: 403", async () => {
    const res = await api("PATCH", `/api/members/${employeeId}`, { token: employeeToken, body: { roleId: null } });
    expectStatus(res, 403, "forbidden");
  });

  await step("list or send invitations: 403", async () => {
    expectStatus(await api("GET", "/api/invitations", { token: employeeToken }), 403, "forbidden");
    const res = await api("POST", "/api/invitations", { token: employeeToken, body: { email: email("friend"), roleId: cashierId } });
    expectStatus(res, 403, "forbidden");
  });

  await step("change the business settings: 403", async () => {
    expectStatus(await api("PATCH", "/api/organizations/me", { token: employeeToken, body: { name: "Mine now" } }), 403, "forbidden");
  });

  await step("change their own name: 200, and only theirs", async () => {
    const res = await api("PATCH", "/api/organizations/me/profile", { token: employeeToken, body: { name: "Sami" } });
    expectStatus(res, 200);
    equal(res.body.name, "Sami", "name");
    const owner = await api("GET", "/api/organizations/me", { token: ownerToken });
    equal(owner.body.profile.name, "Rana Haddad", "the owner's name is unchanged");
  });

  // -------------------------------------------------------------------------
  section("Another business can't see or touch this one");

  let otherToken = "";

  await step("(setup) a second owner signs up with their own business", async () => {
    const otherEmail = email("other-owner");
    await createUser(otherEmail, { organization_name: `E2E Other ${RUN_ID}` });
    otherToken = await login(otherEmail);
    const me = await api("GET", "/api/organizations/me", { token: otherToken });
    expectStatus(me, 200);
    trackOrg(me.body.organization.id);
    check(me.body.organization.id !== orgId, "second owner landed in the first business");
  });

  await step("they see only themselves in GET /api/members", async () => {
    const res = await api("GET", "/api/members", { token: otherToken });
    expectStatus(res, 200);
    equal(res.body.length, 1, "number of members");
  });

  await step("the first business's role is 404 to them", async () => {
    expectStatus(await api("GET", `/api/roles/${cashierId}`, { token: otherToken }), 404, "role_not_found");
  });

  await step("they can't change or remove the first business's employee (404)", async () => {
    expectStatus(await api("PATCH", `/api/members/${employeeId}`, { token: otherToken, body: { roleId: null } }), 404, "member_not_found");
    expectStatus(await api("DELETE", `/api/members/${employeeId}`, { token: otherToken }), 404, "member_not_found");
  });

  await step("they can't give their own role to the first business's employee", async () => {
    const theirRole = await api("POST", "/api/roles", { token: otherToken, body: { name: "Theirs", permissions: [] } });
    expectStatus(theirRole, 201);
    // The owner of business A tries to assign business B's role: the database refuses it.
    const res = await api("PATCH", `/api/members/${employeeId}`, { token: ownerToken, body: { roleId: theirRole.body.id } });
    check(res.status === 404 || res.status === 409, `expected 404 or 409, got ${res.status}: ${JSON.stringify(res.body)}`);
  });

  // -------------------------------------------------------------------------
  section("Owner manages the team");

  await step("deleting a role that still has members returns 409", async () => {
    expectStatus(await api("DELETE", `/api/roles/${cashierId}`, { token: ownerToken }), 409, "in_use");
  });

  await step("the owner can't be given a role (403)", async () => {
    expectStatus(await api("PATCH", `/api/members/${ownerId}`, { token: ownerToken, body: { roleId: cashierId } }), 403, "member_is_owner");
  });

  await step("the owner can't remove themselves (400)", async () => {
    expectStatus(await api("DELETE", `/api/members/${ownerId}`, { token: ownerToken }), 400, "cannot_remove_self");
  });

  await step("PATCH /api/members/:id with roleId null takes the employee's role away", async () => {
    const res = await api("PATCH", `/api/members/${employeeId}`, { token: ownerToken, body: { roleId: null } });
    expectStatus(res, 200);
    equal(res.body.role, null, "role");
    const me = await api("GET", "/api/organizations/me", { token: employeeToken });
    equal(me.body.permissions, [], "employee permissions");
  });

  await step("PATCH /api/members/:id gives the role back", async () => {
    const res = await api("PATCH", `/api/members/${employeeId}`, { token: ownerToken, body: { roleId: cashierId } });
    expectStatus(res, 200);
    equal(res.body.role?.id, cashierId, "role");
  });

  await step("DELETE /api/invitations/:id cancels an invitation and its link stops working", async () => {
    const created = await api("POST", "/api/invitations", { token: ownerToken, body: { email: email("maybe"), roleId: cashierId } });
    expectStatus(created, 201);
    const token = new URL(created.body.inviteUrl).searchParams.get("invite")!;
    expectStatus(await api("DELETE", `/api/invitations/${created.body.invitation.id}`, { token: ownerToken }), 204);
    expectStatus(await api("POST", "/api/invitations/lookup", { body: { token } }), 404, "invitation_invalid");
    expectStatus(await api("DELETE", `/api/invitations/${created.body.invitation.id}`, { token: ownerToken }), 404, "invitation_not_found");
  });

  await step("DELETE /api/members/:id removes the employee and deletes their login", async () => {
    expectStatus(await api("DELETE", `/api/members/${employeeId}`, { token: ownerToken }), 204);
    const { data } = await admin.auth.admin.getUserById(employeeId);
    check(!data.user, "the employee's login still exists");
    forgetUser(employeeId);
  });

  await step("the removed employee's token no longer works", async () => {
    const res = await api("GET", "/api/organizations/me", { token: employeeToken });
    check(res.status === 401 || res.status === 403, `expected 401 or 403, got ${res.status}`);
  });

  await step("with no members left in it, the role can be deleted", async () => {
    expectStatus(await api("DELETE", `/api/roles/${cashierId}`, { token: ownerToken }), 204);
    expectStatus(await api("GET", `/api/roles/${cashierId}`, { token: ownerToken }), 404, "role_not_found");
  });
}


runSuite("organizations, roles, members and invitations", { fn: "my_context" }, run);
