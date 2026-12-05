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

// Verify recovery token and update password
export async function completePasswordReset(
  tokenHash: string,
  newPassword: string
) {
  const recoveryClient = createRecoveryClient();

  // Verify the recovery token
  const { data, error } = await recoveryClient.auth.verifyOtp({
    token_hash: tokenHash,
    type: "recovery",
  });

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
