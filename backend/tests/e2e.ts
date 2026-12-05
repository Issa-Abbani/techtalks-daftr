/**
 * End-to-end test: organizations, roles, members and invitations.
 *
 * Starts the real Express app in this process, on a random free port, and talks
 * to it over HTTP the way the frontend would. The backend talks to the real
 * Supabase project in backend/.env, so this checks the whole chain: routes,
 * validation, middleware, services, RLS policies and database functions.
 *
 * Every user and business it creates has an "e2e-<run id>-" email at
 * example.com, and all of it is deleted at the end, whether the run passed,
 * failed or was stopped with Ctrl+C.
 *
 * Run:  npm run test:e2e     (from backend/)
 * Docs: tests/README.md
 */
import "dotenv/config";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { randomBytes } from "node:crypto";
import app from "../src/app.js";
import { supabase as admin } from "../src/config/supabase.js";
import { PERMISSIONS } from "../src/lib/context.js";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/**
 * How test users are created.
 *  - unset (default): with the admin API, already confirmed. No email is sent,
 *    so it works whatever the "Confirm email" setting is. The same database
 *    trigger runs, with the same metadata the backend's sign-up sends.
 *  - E2E_SIGNUP_VIA_API=1: through POST /api/auth/signup, like a real visitor.
 *    Needs "Confirm email" turned off in Supabase, or the sign-up gets no session
 *    and Supabase tries to send a confirmation email to example.com.
 */
const SIGNUP_VIA_API = process.env.E2E_SIGNUP_VIA_API === "1";
const PASSWORD = "E2e-password-123";
const RUN_ID = randomBytes(4).toString("hex");
const email = (who: string) => `e2e-${RUN_ID}-${who}@example.com`;

// ---------------------------------------------------------------------------
// A small test runner: steps run in order and the run stops at the first
// failure, because later steps depend on what earlier ones created.
// ---------------------------------------------------------------------------

class CheckFailed extends Error {}

let passed = 0;
let currentSection = "";

function section(name: string) {
  currentSection = name;
  console.log(`\n${name}`);
}

async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    console.log(`  ✗ ${name}`);
    const reason = error instanceof Error ? error.message : String(error);
    throw new CheckFailed(`${currentSection} > ${name}\n    ${reason.replace(/\n/g, "\n    ")}`);
  }
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function equal<T>(actual: T, expected: T, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

let baseUrl = "";

interface ApiResponse {
  status: number;
  body: any;
}

/** Calls the backend. Pass token to send it as "Authorization: Bearer <token>". */
async function api(method: string, path: string, options: { token?: string; body?: unknown; rawBody?: string } = {}): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined || options.rawBody !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** Fails with the response body in the message, which is usually what explains the failure. */
function expectStatus(res: ApiResponse, status: number, code?: string) {
  if (res.status !== status || (code !== undefined && res.body?.code !== code)) {
    const wanted = code ? `${status} ${code}` : String(status);
    throw new Error(`expected ${wanted}, got ${res.status}: ${JSON.stringify(res.body)}`);
  }
}

// ---------------------------------------------------------------------------
// Users, and cleanup
// ---------------------------------------------------------------------------

const createdUserIds = new Set<string>();
const createdOrgIds = new Set<string>();

type SignUpMetadata = { organization_name: string; currency?: string } | { invite_token: string };

/** Creates a user (see SIGNUP_VIA_API above) and returns their id. */
async function createUser(userEmail: string, metadata: SignUpMetadata): Promise<string> {
  if (SIGNUP_VIA_API) {
    const body =
      "invite_token" in metadata
        ? { email: userEmail, password: PASSWORD, inviteToken: metadata.invite_token }
        : { email: userEmail, password: PASSWORD, organizationName: metadata.organization_name, currency: metadata.currency };
    const res = await api("POST", "/api/auth/signup", { body });
    expectStatus(res, 201);
    check(res.body.session, 'sign-up returned no session: turn off "Confirm email" or unset E2E_SIGNUP_VIA_API');
    createdUserIds.add(res.body.user.id);
    return res.body.user.id;
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: userEmail,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: metadata,
  });
  if (error) throw new Error(`creating ${userEmail} failed: ${error.message}`);
  createdUserIds.add(data.user.id);
  return data.user.id;
}

/** Logs in through the backend and returns the access token. */
async function login(userEmail: string): Promise<string> {
  const res = await api("POST", "/api/auth/login", { body: { email: userEmail, password: PASSWORD } });
  expectStatus(res, 200);
  check(res.body.session?.access_token, "login returned no access token");
  return res.body.session.access_token;
}

/** Deletes everything this run created. Safe to call more than once. */
async function cleanup() {
  // Deleting a business cascades to its profiles, roles, invitations and so on.
  if (createdOrgIds.size > 0) {
    const { error } = await admin.from("organization").delete().in("id", [...createdOrgIds]);
    if (error) console.error(`  ! could not delete test businesses ${[...createdOrgIds].join(", ")}: ${error.message}`);
    else createdOrgIds.clear();
  }
  for (const id of [...createdUserIds]) {
    const { error } = await admin.auth.admin.deleteUser(id);
    // "User not found" means the test already removed them.
    if (error && error.status !== 404) console.error(`  ! could not delete test user ${id}: ${error.message}`);
    else createdUserIds.delete(id);
  }
}

// ---------------------------------------------------------------------------
// The tests
// ---------------------------------------------------------------------------

async function run() {
  section("Setup");

  await step("the database has the roles_and_context migration", async () => {
    // Called with the admin key there's no signed-in user, so a working
    // my_context() returns null. A missing function gives PGRST202.
    const { error } = await admin.rpc("my_context");
    if (error?.code === "PGRST202") {
      throw new Error("my_context() is missing. Apply the migration first: npx supabase db push --remote");
    }
    // 42501 (no execute grant for the admin role) also proves the function exists.
    check(!error || error.code === "42501", `my_context() failed: ${error?.message}`);
  });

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
    expectStatus(res, 400, "validation_error");
    const fields = res.body.details.map((d: { field: string }) => d.field).sort();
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

  await step("GET /api/organizations/me shows the business, owner role and every permission", async () => {
    const res = await api("GET", "/api/organizations/me", { token: ownerToken });
    expectStatus(res, 200);
    orgId = res.body.organization.id;
    createdOrgIds.add(orgId);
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

  // -------------------------------------------------------------------------
  section("Another business can't see or touch this one");

  let otherToken = "";

  await step("(setup) a second owner signs up with their own business", async () => {
    const otherEmail = email("other-owner");
    await createUser(otherEmail, { organization_name: `E2E Other ${RUN_ID}` });
    otherToken = await login(otherEmail);
    const me = await api("GET", "/api/organizations/me", { token: otherToken });
    expectStatus(me, 200);
    createdOrgIds.add(me.body.organization.id);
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
    createdUserIds.delete(employeeId);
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

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  console.log(`Daftr e2e: run ${RUN_ID}, users created ${SIGNUP_VIA_API ? "through POST /api/auth/signup" : "with the admin API"}`);
  console.log(`Supabase: ${process.env.SUPABASE_URL}`);

  let stopping = false;
  process.on("SIGINT", async () => {
    if (stopping) process.exit(130);
    stopping = true;
    console.log("\nStopped. Cleaning up...");
    await cleanup();
    process.exit(130);
  });

  let failure: unknown = null;
  try {
    await run();
  } catch (error) {
    failure = error;
  } finally {
    console.log("\nCleaning up test data...");
    await cleanup();
    await new Promise((resolve) => server.close(resolve));
  }

  if (failure) {
    console.log(`\nFAILED after ${passed} passing checks:\n  ${failure instanceof CheckFailed ? failure.message : failure}`);
    process.exitCode = 1;
    return;
  }
  console.log(`\nAll ${passed} checks passed.`);
}

main();
