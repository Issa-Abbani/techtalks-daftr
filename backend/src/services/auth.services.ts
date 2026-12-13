import { supabase, createAuthClient, createRecoveryClient } from "../config/supabase.js";

// Exactly one of organizationName / inviteToken. The database trigger reads
// these from the user's metadata: organization_name creates a new business
// with this user as owner; invite_token joins the business that invited them.
type SignUpData =
  | { email: string; password: string; organizationName: string; currency?: "USD" | "LBP" | undefined }
  | { email: string; password: string; inviteToken: string };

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
    options: { data },
  });
}

export async function loginUser({ email, password }: LoginData) {
  return await createAuthClient().auth.signInWithPassword({
    email,
    password,
  });
}

export async function requestPasswordReset(email: string) {
  return await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.FRONTEND_URL}/reset-password`,
  });
}

/**
 * Checks a password reset and sets the new password. `proof` is the token hash
 * from a reset link, or the email and the 6-digit code from the reset email.
 */
export async function completePasswordReset(
  proof: { tokenHash: string } | { email: string; code: string },
  newPassword: string
) {
  const recoveryClient = createRecoveryClient();

  // Verify the recovery token
  const { data, error } = await recoveryClient.auth.verifyOtp(
    "tokenHash" in proof
      ? { token_hash: proof.tokenHash, type: "recovery" }
      : { email: proof.email, token: proof.code, type: "recovery" }
  );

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

/** Confirms a new account's email with the 6-digit code from the sign-up email. Returns a session. */
export async function verifyEmailCode(email: string, code: string) {
  return await createAuthClient().auth.verifyOtp({ email, token: code, type: "email" });
}

/** Sends the sign-up email (with a new code) again, for an account not confirmed yet. */
export async function resendVerification(email: string) {
  return await createAuthClient().auth.resend({ type: "signup", email });
}

/** Ends the session this access token belongs to: its refresh token stops working. */
export async function signOutSession(accessToken: string) {
  return await supabase.auth.admin.signOut(accessToken, "local");
}
