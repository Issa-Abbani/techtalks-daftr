// Shared by the log in and sign up forms, so both accept the same email addresses.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value: string) {
  return EMAIL_PATTERN.test(value);
}

/*
 * Password rules for every form that sets a password: sign up, join with an invitation and
 * reset password. Log in only checks that something was typed, so accounts made before these
 * rules can still sign in. The backend checks the same rules (backend/src/utils/password.ts),
 * so the rules can't be skipped by calling the API directly; keep the two in step.
 */
export const MIN_PASSWORD_LENGTH = 10;
// Supabase Auth hashes with bcrypt, which ignores everything after 72 bytes.
export const MAX_PASSWORD_LENGTH = 72;

export type PasswordRule = "length" | "lower" | "upper" | "number" | "symbol" | "noSpaces" | "notEmail";

export const PASSWORD_RULES: PasswordRule[] = ["length", "lower", "upper", "number", "symbol", "noSpaces", "notEmail"];

function byteLength(value: string) {
  return new TextEncoder().encode(value).length;
}

/** Whether `password` meets one rule. `email` is the address the account is for, if known. */
export function passesRule(rule: PasswordRule, password: string, email = ""): boolean {
  switch (rule) {
    case "length":
      return password.length >= MIN_PASSWORD_LENGTH && byteLength(password) <= MAX_PASSWORD_LENGTH;
    case "lower":
      return /[a-z]/.test(password);
    case "upper":
      return /[A-Z]/.test(password);
    case "number":
      return /[0-9]/.test(password);
    case "symbol":
      // Any printable character that isn't a letter, digit or space: ! @ # $ % - _ and so on.
      return /[^A-Za-z0-9\s]/.test(password);
    case "noSpaces":
      // Spaces, tabs, line breaks and invisible control characters are refused.
      return password.length > 0 && !/[\s\u0000-\u001f\u007f]/.test(password);
    case "notEmail": {
      // The part before the @ is the easiest thing to guess. Very short names (like "a") are ignored.
      const name = email.trim().toLowerCase().split("@")[0] ?? "";
      return password.length > 0 && (name.length < 3 || !password.toLowerCase().includes(name));
    }
  }
}

/** The rules `password` doesn't meet yet, in display order. Empty means the password is fine. */
export function failedPasswordRules(password: string, email = ""): PasswordRule[] {
  return PASSWORD_RULES.filter((rule) => !passesRule(rule, password, email));
}
