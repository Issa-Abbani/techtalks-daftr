import { forgetDrafts } from "@/lib/on-device";
import { loginPath } from "@/lib/routes";
import { clearSession, getSession, saveSession, type ApiSession, type Session } from "@/lib/session";
import { hasLocale, defaultLocale } from "@/lib/i18n-config";

/*
 * Calls to the backend (backend/, NEXT_PUBLIC_API_URL) as the signed-in user.
 *
 * Every request carries the session's access token. A token about to run out is refreshed
 * first; a request the backend still turns away (401) is refreshed once and tried again. When
 * the session can't be refreshed, it's cleared and the visitor goes to the log in page.
 *
 * Errors come back as ApiError, with the backend's { message, code, details }.
 */

/** The backend's address, without a slash at the end. */
export function apiUrl() {
  return (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The backend's error code, e.g. "name_taken", or "network" when the backend couldn't be reached. */
    public code?: string,
    public details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Refresh this long before the token runs out, so a request never leaves with a dying token.
const REFRESH_MARGIN_MS = 60_000;

// One refresh at a time: requests that find the token expiring all wait for the same one,
// since each refresh token works only once.
let refreshing: Promise<Session | null> | null = null;

function refreshSession(stale: Session): Promise<Session | null> {
  refreshing ??= (async () => {
    try {
      // Another tab may have refreshed already: use its session.
      const current = getSession();
      if (current && current.refreshToken !== stale.refreshToken) return current;
      const response = await fetch(`${apiUrl()}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: stale.refreshToken }),
      });
      if (!response.ok) return null;
      const { session } = (await response.json()) as { session: ApiSession };
      saveSession(session);
      return getSession();
    } catch {
      // Offline: keep the session, the next request can try again.
      return stale;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Ends the session on this device and opens the log in page, in the language being read. */
function sendToLogin(): never {
  clearSession();
  const lang = window.location.pathname.split("/")[1];
  window.location.assign(loginPath(hasLocale(lang) ? lang : defaultLocale));
  throw new ApiError(401, "Your session has ended. Log in again.", "session_expired");
}

type Query = Record<string, string | number | null | undefined>;

export type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  /** Added to the address; empty values are left out. */
  query?: Query;
};

/** Calls the backend as the signed-in user. Resolves to the response's JSON (undefined for 204). */
export async function api<T>(path: string, { method = "GET", body, query }: RequestOptions = {}): Promise<T> {
  let session = getSession();
  if (!session) sendToLogin();
  if (session.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
    session = await refreshSession(session);
    if (!session) sendToLogin();
  }

  const address = new URL(`${apiUrl()}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") address.searchParams.set(key, String(value));
  }

  const send = (token: string) =>
    fetch(address, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  let response: Response;
  try {
    response = await send(session.accessToken);
    if (response.status === 401) {
      const renewed = await refreshSession(session);
      if (!renewed || renewed.accessToken === session.accessToken) sendToLogin();
      response = await send(renewed.accessToken);
      if (response.status === 401) sendToLogin();
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, "Couldn't reach the server.", "network");
  }

  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => null)) as
    | { message?: string; code?: string; details?: unknown }
    | null;
  if (!response.ok) {
    throw new ApiError(response.status, data?.message ?? "Something went wrong.", data?.code, data?.details);
  }
  return data as T;
}

/**
 * A POST to the backend without a session: for the log in, sign up, email and password pages.
 * Throws ApiError like api() does; a 401 here is an answer, not an ended session.
 */
export async function postPublic<T>(path: string, body: unknown, method: "POST" | "PATCH" = "POST"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Couldn't reach the server.", "network");
  }
  const data = (await response.json().catch(() => null)) as
    | { message?: string; code?: string; details?: unknown }
    | null;
  if (!response.ok) {
    throw new ApiError(response.status, data?.message ?? "Something went wrong.", data?.code, data?.details);
  }
  return data as T;
}

/** Ends the session: on the backend (its refresh token stops working) and on this device. */
export async function logOut() {
  const session = getSession();
  if (session) {
    // Best effort: even if the server can't be reached, this device forgets the session.
    await fetch(`${apiUrl()}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.accessToken}` },
    }).catch(() => undefined);
  }
  forgetDrafts();
  clearSession();
}
