/**
 * Shared by the end-to-end suites (*.e2e.ts): a small step runner, HTTP helpers,
 * test users, and cleanup.
 *
 * runSuite() starts the real Express app in this process, on a random free
 * port, and the suite talks to it over HTTP the way the frontend would. The
 * backend talks to the real Supabase project in backend/.env, so every check
 * covers the whole chain: routes, validation, middleware, services, RLS
 * policies and database functions.
 *
 * Every user and business a suite creates has an "e2e-<run id>-" email at
 * example.com, and all of it is deleted at the end, whether the run passed,
 * failed or was stopped with Ctrl+C.
 *
 * Docs: tests/README.md
 */
import "dotenv/config";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { randomBytes } from "node:crypto";
import app from "../src/app.js";
import { supabase } from "../src/config/supabase.js";

/** The Supabase admin client. Use it for setup only (e.g. changing a plan), never for the thing being tested. */
export const admin = supabase;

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
export const PASSWORD = "E2e-password-123";
export const RUN_ID = randomBytes(4).toString("hex");

/** A unique test email for this run: email("owner") -> e2e-1a2b3c4d-owner@example.com */
export const email = (who: string) => `e2e-${RUN_ID}-${who}@example.com`;

// ---------------------------------------------------------------------------
// A small test runner: steps run in order and the run stops at the first
// failure, because later steps depend on what earlier ones created.
// ---------------------------------------------------------------------------

class CheckFailed extends Error {}

let passed = 0;
let currentSection = "";

export function section(name: string) {
  currentSection = name;
  console.log(`\n${name}`);
}

export async function step(name: string, fn: () => Promise<void>) {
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

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function equal<T>(actual: T, expected: T, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

let baseUrl = "";

export interface ApiResponse {
  status: number;
  body: any;
}

/** Calls the backend. Pass token to send it as "Authorization: Bearer <token>". */
export async function api(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; rawBody?: string } = {}
): Promise<ApiResponse> {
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
export function expectStatus(res: ApiResponse, status: number, code?: string) {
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

/** Marks a business for deletion at the end of the run. */
export const trackOrg = (orgId: string) => createdOrgIds.add(orgId);
/** Marks a login the test made through the API for deletion at the end of the run. */
export const trackUser = (userId: string) => createdUserIds.add(userId);
/** Tells cleanup a user was already deleted by the test. */
export const forgetUser = (userId: string) => createdUserIds.delete(userId);

type SignUpMetadata = { organization_name: string; currency?: string } | { invite_token: string };

/**
 * Creates a user (see SIGNUP_VIA_API above) and returns their id.
 * A new business starts as "applying" and can't use the app until a platform admin approves it.
 * Most suites test the app itself, so the business is approved straight away unless
 * `approve: false` is passed (the admin suite tests the approval steps).
 */
export async function createUser(userEmail: string, metadata: SignUpMetadata, options: { approve?: boolean } = {}): Promise<string> {
  const id = await createAuthUser(userEmail, metadata);
  if ("organization_name" in metadata && options.approve !== false) await approveBusinessOf(id);
  return id;
}

/** Approves the business this user owns, with the admin key (test setup only), and marks it for deletion. */
export async function approveBusinessOf(userId: string) {
  const { data: profile, error } = await admin.from("profiles").select("org_id").eq("id", userId).single();
  if (error) throw new Error(`finding the business of ${userId} failed: ${error.message}`);
  trackOrg(profile.org_id);
  const { error: updateError } = await admin.from("organization").update({ status: "approved" }).eq("id", profile.org_id);
  if (updateError) throw new Error(`approving ${profile.org_id} failed: ${updateError.message}`);
}

async function createAuthUser(userEmail: string, metadata: SignUpMetadata): Promise<string> {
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
export async function login(userEmail: string): Promise<string> {
  const res = await api("POST", "/api/auth/login", { body: { email: userEmail, password: PASSWORD } });
  expectStatus(res, 200);
  check(res.body.session?.access_token, "login returned no access token");
  return res.body.session.access_token;
}

/**
 * Signs up a new owner with their own business and logs them in.
 * The business is deleted at the end of the run.
 */
export async function createOwner(who: string, organizationName: string, options: { approve?: boolean } = {}) {
  const ownerEmail = email(who);
  const id = await createUser(ownerEmail, { organization_name: organizationName }, options);
  const token = await login(ownerEmail);
  const me = await api("GET", "/api/organizations/me", { token });
  expectStatus(me, 200);
  trackOrg(me.body.organization.id);
  return { id, email: ownerEmail, token, orgId: me.body.organization.id as string };
}

/** Deletes everything this run created. Safe to call more than once. */
async function cleanup() {
  // Deleting a business cascades to its profiles, roles, invitations, products, sales and so on.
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
// Running a suite
// ---------------------------------------------------------------------------

/**
 * Starts the app, runs the suite's steps, cleans up, and sets the exit code.
 * `migrationCheck` names a database function the suite needs; if it's missing
 * the run stops before creating anything and says to apply the migrations.
 */
export async function runSuite(title: string, migrationCheck: { fn: string; args?: Record<string, unknown> }, run: () => Promise<void>) {
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  console.log(`Daftr e2e: ${title}`);
  console.log(`Run ${RUN_ID}, users created ${SIGNUP_VIA_API ? "through POST /api/auth/signup" : "with the admin API"}`);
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
    section("Setup");
    await step(`the database is up to date (${migrationCheck.fn}() exists)`, async () => {
      const { error } = await admin.rpc(migrationCheck.fn, migrationCheck.args ?? {});
      // PGRST202 means no such function. Any other answer, including "permission
      // denied" (42501) for the admin key, proves it exists.
      if (error?.code === "PGRST202") {
        throw new Error(`${migrationCheck.fn}() is missing. Apply the migrations first: npx supabase db push --remote`);
      }
    });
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
