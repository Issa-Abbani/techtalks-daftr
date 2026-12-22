import { supabase, createAuthClient, createRecoveryClient } from "../config/supabase.js";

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

/** Sends the reset email. Its link (the "Reset password" template) opens /reset-password?token_hash=…. */
export async function requestPasswordReset(email: string) {
  return await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.FRONTEND_URL}/reset-password`,
  });
}

/** Checks a password reset with the token hash from the reset link, and sets the new password. */
export async function completePasswordReset(tokenHash: string, newPassword: string) {
  const recoveryClient = createRecoveryClient();

  // Verify the recovery token
  const { data, error } = await recoveryClient.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });

  if (error || !data.session) {
    return {
      error: error ?? new Error("Could not establish recovery session"),
    };
  }

  // Update password using the recovery session
  const { error: updateError } =
    await recoveryClient.auth.updateUser({
      password: newPassword,
    });

  return { error: updateError };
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
