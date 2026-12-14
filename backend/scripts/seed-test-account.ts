/**
 * Creates (or resets) one ready-to-use test login for the demo Supabase project:
 * the owner of a test business, with its email already confirmed, so you can log in straight away.
 *
 *   npm run seed:test-account        (from backend/)
 *
 * The login is read from backend/.env:
 *   TEST_ACCOUNT_EMAIL     default test-owner@example.com
 *   TEST_ACCOUNT_PASSWORD  if missing, a strong one is generated and saved to backend/.env
 * backend/.env is ignored by git, so the password never reaches GitHub. The script prints the
 * email but not the password: open backend/.env to see it.
 *
 * Running it again is safe. It finds the same login, sets its password back to the one in .env,
 * confirms the email, and makes sure the business is on the "plus" plan (so plan limits such
 * as "1 user on starter" don't get in the way of testing invitations).
 *
 * God dashboard: once the business-approval work adds the platform_admin table, this script
 * also puts the test login in it, so the same email and password open /admin. Until then that
 * step is skipped. While ADMIN_OPEN_FOR_TESTING=true, any login can open it anyway.
 *
 * Only for the demo project. Don't run it against a project with real businesses.
 */
import "dotenv/config";
import { randomInt } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { passwordProblems } from "../src/lib/password.js";

const ENV_FILE = resolve(__dirname, "../.env");
const BUSINESS_NAME = "Daftr Test Shop";

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_KEY;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!url || !secretKey || !publishableKey) {
  throw new Error("backend/.env needs SUPABASE_URL, SUPABASE_KEY and SUPABASE_PUBLISHABLE_KEY.");
}

const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const admin = createClient(url, secretKey, options);

/** A random password that meets every rule: 20 characters with each kind mixed in. */
function generatePassword(): string {
  const sets = ["abcdefghijkmnpqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@%^*-_+=?"];
  const all = sets.join("");
  const chars = sets.map((set) => set[randomInt(set.length)]!);
  while (chars.length < 20) chars.push(all[randomInt(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

/** Adds KEY=value lines to backend/.env, starting on a new line. */
function saveToEnv(lines: string[]) {
  const current = readFileSync(ENV_FILE, "utf8");
  const prefix = current.length && !current.endsWith("\n") ? "\n" : "";
  appendFileSync(ENV_FILE, `${prefix}\n# Test login made by scripts/seed-test-account.ts (demo project only)\n${lines.join("\n")}\n`);
}

async function findUserId(email: string): Promise<string | undefined> {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listing users failed: ${error.message}`);
    const match = data.users.find((user) => user.email?.toLowerCase() === email);
    if (match) return match.id;
    if (data.users.length < 200) return undefined;
  }
}

async function main() {
  const email = (process.env.TEST_ACCOUNT_EMAIL || "test-owner@example.com").trim().toLowerCase();
  let password = process.env.TEST_ACCOUNT_PASSWORD;
  const newLines: string[] = [];
  if (!process.env.TEST_ACCOUNT_EMAIL) newLines.push(`TEST_ACCOUNT_EMAIL=${email}`);
  if (!password) {
    password = generatePassword();
    // Quoted, because dotenv reads an unquoted # as the start of a comment.
    newLines.push(`TEST_ACCOUNT_PASSWORD="${password}"`);
  }
  const problems = passwordProblems(password, email);
  if (problems.length) throw new Error(`TEST_ACCOUNT_PASSWORD breaks the password rules: ${problems.join(" ")}`);

  // 1. The login: create it, or reset the existing one's password.
  let userId = await findUserId(email);
  if (userId) {
    const { error } = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
    if (error) throw new Error(`updating ${email} failed: ${error.message}`);
    console.log(`Found ${email}; password reset to the one in backend/.env.`);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      // The sign-up trigger reads this and creates the business, with this login as owner.
      user_metadata: { organization_name: BUSINESS_NAME },
    });
    if (error) throw new Error(`creating ${email} failed: ${error.message}`);
    userId = data.user.id;
    console.log(`Created ${email}, owner of "${BUSINESS_NAME}".`);
  }
  // Saved only once the login exists, so a failed run doesn't leave a password for nothing.
  if (newLines.length) {
    saveToEnv(newLines);
    console.log("Saved the login to backend/.env.");
  }

  // 2. The business: approved (new businesses start as "applying") and on the plus plan,
  //    so neither the approval step nor plan limits get in the way of testing.
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("org_id")
    .eq("id", userId)
    .single();
  if (profileError) throw new Error(`reading the profile failed: ${profileError.message}`);
  const { error: planError } = await admin.from("organization").update({ plan: "plus" }).eq("id", profile.org_id);
  console.log(planError ? `Couldn't set the plus plan (${planError.message}); it stays as it was.` : "Business is on the plus plan.");
  const { error: statusError } = await admin.from("organization").update({ status: "approved" }).eq("id", profile.org_id);
  if (!statusError) console.log("Business is approved.");
  else if (!/status/.test(statusError.message)) console.log(`Couldn't approve the business: ${statusError.message}`);

  // 3. The God dashboard: only once its table exists.
  const { error: adminError } = await admin
    .from("platform_admin")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (!adminError) console.log("Added to platform_admin: this login can open the God dashboard.");
  else if (/platform_admin|schema cache|does not exist/i.test(adminError.message)) {
    console.log("platform_admin doesn't exist yet (business approval isn't built), so that step was skipped.");
  } else console.log(`Couldn't add to platform_admin: ${adminError.message}`);

  // 4. Proof: log in the way the app does.
  const { error: loginError } = await createClient(url!, publishableKey!, options).auth.signInWithPassword({ email, password });
  if (loginError) throw new Error(`logging in as ${email} failed: ${loginError.message}`);
  console.log(`\nReady. Log in with ${email} and the TEST_ACCOUNT_PASSWORD in backend/.env.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
