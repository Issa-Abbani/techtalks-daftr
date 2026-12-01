import { supabase } from "../config/supabase.js";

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