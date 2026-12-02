import { supabase, createRecoveryClient  } from "../config/supabase.js";

interface SignUpData {
  email: string;
  password: string;
  fullName: string;
}

interface LoginData {
  email: string;
  password: string;
}

//Note that this is just a basic version until we determine how auth will interact with db schema. Make sure to adjust later

export async function signUpUser({
  email,
  password,
  fullName,
}: SignUpData) {
  return await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
      },
    },
  });
}

export async function loginUser({
  email,
  password,
}: LoginData) {
  return await supabase.auth.signInWithPassword({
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