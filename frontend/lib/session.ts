/*
 * The signed-in session: the tokens the backend's log in (or sign up) answered with, kept in
 * this browser's localStorage so a reload stays signed in.
 *
 * The access token goes with every API request (lib/api.ts). It lasts about an hour; the
 * refresh token swaps for a new session before then (POST /api/auth/refresh). Each refresh
 * token works once, so the new session replaces the old one here.
 */

const STORAGE_KEY = "daftr.session";

export type Session = {
  accessToken: string;
  refreshToken: string;
  /** When the access token stops working, in milliseconds since 1970. */
  expiresAt: number;
};

/** The session as Supabase sends it through the backend: snake_case, expires_at in seconds. */
export type ApiSession = { access_token: string; refresh_token: string; expires_at?: number; expires_in?: number };

const listeners = new Set<() => void>();

/** The stored session, or null when signed out (or on the server, which has no localStorage). */
export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as Session | null;
    return stored && typeof stored.accessToken === "string" && typeof stored.refreshToken === "string" ? stored : null;
  } catch {
    return null;
  }
}

/** Keeps a session from log in, sign up or a refresh. */
export function saveSession(session: ApiSession) {
  const expiresAt = session.expires_at
    ? session.expires_at * 1000
    : Date.now() + (session.expires_in ?? 3600) * 1000;
  const stored: Session = { accessToken: session.access_token, refreshToken: session.refresh_token, expiresAt };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  listeners.forEach((listener) => listener());
}

/** Signs out on this device: forgets the tokens. */
export function clearSession() {
  window.localStorage.removeItem(STORAGE_KEY);
  listeners.forEach((listener) => listener());
}

/** Calls `listener` whenever the session is saved or cleared. Returns the way to stop. */
export function onSessionChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/*
 * The email a new account was made with, between signing up (or joining) and opening the link
 * in its confirmation email, so Check your email can send a new link. Kept for this tab only
 * (sessionStorage), not in the address.
 */
const PENDING_EMAIL_KEY = "daftr.pendingEmail";

export function rememberPendingEmail(email: string) {
  try {
    window.sessionStorage.setItem(PENDING_EMAIL_KEY, email);
  } catch {
    // Storage blocked: Check your email will say it can't send a new link.
  }
}

export function pendingEmail(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(PENDING_EMAIL_KEY);
  } catch {
    return null;
  }
}

export function forgetPendingEmail() {
  try {
    window.sessionStorage.removeItem(PENDING_EMAIL_KEY);
  } catch {
    // Nothing to forget.
  }
}
