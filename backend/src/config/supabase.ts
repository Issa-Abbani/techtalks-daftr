import "dotenv/config";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey || !supabasePublishableKey) {
  throw new Error(
    "Missing Supabase environment variables: SUPABASE_URL, SUPABASE_KEY and SUPABASE_PUBLISHABLE_KEY are required"
  );
}

const serverOptions = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
};

/**
 * Admin client (secret key). Bypasses row-level security, so use it only for
 * things a signed-in user can't do themselves: checking a token, reading an
 * invitation before sign-up, deleting a removed member's login.
 *
 * Never sign anyone in with this client: a sign-in stores that user's session on
 * the client, and every later admin query would then run as that user.
 */
export const supabase = createClient(supabaseUrl, supabaseKey, serverOptions);

/**
 * A fresh client for one sign-up, log-in or password reset. Each call gets its
 * own client so one person's session never leaks into another request.
 */
export function createAuthClient(): SupabaseClient {
  return createClient(supabaseUrl!, supabasePublishableKey!, serverOptions);
}

/**
 * A client that acts as the signed-in user. Row-level security and the database
 * functions see this user (auth.uid()), so the database itself enforces which
 * business they belong to and what they may do.
 */
export function createUserClient(accessToken: string): SupabaseClient {
  return createClient(supabaseUrl!, supabasePublishableKey!, {
    ...serverOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

export function createRecoveryClient(): SupabaseClient {
  return createClient(supabaseUrl!, supabaseKey!, serverOptions);
}
