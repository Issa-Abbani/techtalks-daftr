/*
 * Password rules for every request that sets a password: sign up (including joining with an
 * invitation) and reset password. Logging in doesn't check them, so accounts made before these
 * rules can still sign in.
 *
 * The frontend shows the same rules as a checklist (frontend/components/auth/validation.ts).
 * Keep the two in step: this copy is the one that counts, since anyone can call the API directly.
 */
export const MIN_PASSWORD_LENGTH = 10;
// Supabase Auth hashes with bcrypt, which ignores everything after 72 bytes.
export const MAX_PASSWORD_LENGTH = 72;

const RULES: { test: (password: string, emailName: string) => boolean; message: string }[] = [
  {
    test: (p) => p.length >= MIN_PASSWORD_LENGTH && Buffer.byteLength(p, "utf8") <= MAX_PASSWORD_LENGTH,
    message: `Use ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`,
  },
  { test: (p) => /[a-z]/.test(p), message: "Add a lowercase letter." },
  { test: (p) => /[A-Z]/.test(p), message: "Add a capital letter." },
  { test: (p) => /[0-9]/.test(p), message: "Add a number." },
  { test: (p) => /[^A-Za-z0-9\s]/.test(p), message: "Add a symbol, like ! @ # $ % or -." },
  { test: (p) => !/[\s\u0000-\u001f\u007f]/.test(p), message: "Remove spaces and hidden characters." },
  {
    test: (p, name) => name.length < 3 || !p.toLowerCase().includes(name),
    message: "Don't use your email name in the password.",
  },
];

/** The messages for every rule `password` breaks; empty when it's fine. */
export function passwordProblems(password: string, email = ""): string[] {
  const emailName = email.trim().toLowerCase().split("@")[0] ?? "";
  return RULES.filter((rule) => !rule.test(password, emailName)).map((rule) => rule.message);
}
