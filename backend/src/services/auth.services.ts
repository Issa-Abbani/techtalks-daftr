import { supabase, createAuthClient } from "../config/supabase.js";

// Exactly one of organizationName / inviteToken. The database trigger reads
// these from the user's metadata: organization_name creates a new business
// with this user as owner; invite_token joins the business that invited them.
type SignUpData =
  | { email: string; password: string; organizationName: string; currency?: "USD" | "LBP" | undefined }
  | { email: string; password: string; inviteToken: string };

/**
 * Where the link in the sign-up email lands once Supabase has confirmed the email: the site, with
 * the new session after the "#" (the frontend's EmailLinkHandler signs them in). Supabase only
 * goes there if the address is in its allowed Redirect URLs; otherwise it uses its Site URL.
 */
const confirmedRedirect = () => `${process.env.FRONTEND_URL}/login`;

interface LoginData {
  email: string;
  password: string;
}

export async function signUpUser(input: SignUpData) {
  const data =
    "inviteToken" in input
      ? { invite_token: input.inviteToken }
      : { organization_name: input.organizationName, currency: input.currency ?? "USD" };

  // A fresh client per call: signUp and signInWithPassword store the session on
  // the client, and the shared admin client must never hold a user's session.
  return await createAuthClient().auth.signUp({
    email: input.email,
    password: input.password,
    options: { data, emailRedirectTo: confirmedRedirect() },
  });
}

export async function loginUser({ email, password }: LoginData) {
  return await createAuthClient().auth.signInWithPassword({
    email,
    password,
  });
}

/**
 * Sends the reset email. Supabase's built-in email links to Supabase, which checks the link and
 * sends the person to /reset-password with a short-lived session after the "#".
 */
export async function requestPasswordReset(email: string) {
  return await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.FRONTEND_URL}/reset-password`,
  });
}

/** How long after the reset email its session may set a new password. */
const RESET_WINDOW_SECONDS = 60 * 60;

/**
 * Whether this session came from the reset email: a reset was asked for in the last hour, and the
 * session started from an email link after that. (Supabase marks a session from any email link as
 * "otp", so the time of the reset email is what tells a reset link apart.)
 */
function startedFromResetEmail(accessToken: string, recoverySentAt: string | undefined) {
  if (!recoverySentAt) return false;
  const sentAt = Math.floor(Date.parse(recoverySentAt) / 1000);
  if (!(Date.now() / 1000 - sentAt <= RESET_WINDOW_SECONDS)) return false;
  // Supabase has already checked this token (getUser), so its claims can be read as they are.
  const claims = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8"));
  const methods: unknown = claims.amr;
  return (
    Array.isArray(methods) &&
    methods.some((entry) => (entry?.method === "otp" || entry?.method === "recovery") && entry.timestamp >= sentAt)
  );
}

/**
 * Sets a new password with the session from the reset link, then ends that session so the
 * person logs in with the new password. Returns false when the link's session isn't valid.
 */
export async function completePasswordReset(accessToken: string, newPassword: string): Promise<boolean> {
  const { data, error } = await supabase.auth.getUser(accessToken);
  if (error || !data.user || !startedFromResetEmail(accessToken, data.user.recovery_sent_at)) return false;

  const { error: updateError } = await supabase.auth.admin.updateUserById(data.user.id, { password: newPassword });
  if (updateError) throw updateError;

  await supabase.auth.admin.signOut(accessToken, "local");
  return true;
}

/** A new session from a refresh token, for staying signed in after the access token expires. */
export async function refreshSession(refreshToken: string) {
  return await createAuthClient().auth.refreshSession({ refresh_token: refreshToken });
}

/** Sends the sign-up email (with a new link) again, for an account not confirmed yet. */
export async function resendVerification(email: string) {
  return await createAuthClient().auth.resend({ type: "signup", email, options: { emailRedirectTo: confirmedRedirect() } });
}

/** Ends the session this access token belongs to: its refresh token stops working. */
export async function signOutSession(accessToken: string) {
  return await supabase.auth.admin.signOut(accessToken, "local");
}
