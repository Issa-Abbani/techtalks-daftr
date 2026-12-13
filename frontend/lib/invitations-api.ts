import type { ApiSession } from "@/lib/session";

/*
 * The Join page's two backend calls (backend/src/controllers):
 *   lookupInvitation  POST /api/invitations/lookup { token } (public): which business and role
 *                     the link is for, and the email it was sent to. 404 when the link is unknown,
 *                     cancelled, already used or expired.
 *   joinWithInvitation POST /api/auth/signup { email, password, inviteToken }: creates the login
 *                     and joins the business that sent the invitation.
 *
 * The API lives at NEXT_PUBLIC_API_URL. Without it, calls go to this site's own /api, which suits
 * a reverse proxy in front of both, and lets the tests answer them.
 */

export type InvitationDetails = {
  email: string;
  organizationName: string | null;
  roleName: string | null;
  /** When the link stops working (an ISO time). */
  expiresAt: string;
};

export type LookupResult = { ok: true; invitation: InvitationDetails } | { ok: false; error: "invalid" | "failed" };

/**
 * "Ok" (with a session when the email needs no confirming), or the server's own message (in
 * English) for a problem, or null when the request failed.
 */
export type JoinResult = { ok: true; session: ApiSession | null } | { ok: false; message: string | null };

function apiUrl(path: string) {
  return `${process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") ?? ""}${path}`;
}

function isInvitation(data: unknown): data is InvitationDetails {
  if (typeof data !== "object" || data === null) return false;
  const value = data as Record<string, unknown>;
  return (
    typeof value.email === "string" &&
    typeof value.expiresAt === "string" &&
    (value.organizationName === null || typeof value.organizationName === "string") &&
    (value.roleName === null || typeof value.roleName === "string")
  );
}

export async function lookupInvitation(token: string): Promise<LookupResult> {
  try {
    const response = await fetch(apiUrl("/api/invitations/lookup"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // In the body, not the address, so the token stays out of server logs.
      body: JSON.stringify({ token }),
    });
    if (response.status === 404 || response.status === 400) return { ok: false, error: "invalid" };
    if (!response.ok) return { ok: false, error: "failed" };
    const data: unknown = await response.json();
    return isInvitation(data) ? { ok: true, invitation: data } : { ok: false, error: "failed" };
  } catch {
    return { ok: false, error: "failed" };
  }
}

export async function joinWithInvitation(input: { email: string; password: string; token: string }): Promise<JoinResult> {
  try {
    const response = await fetch(apiUrl("/api/auth/signup"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: input.email, password: input.password, inviteToken: input.token }),
    });
    const data: unknown = await response.json().catch(() => null);
    if (response.ok) {
      const session = typeof data === "object" && data !== null && "session" in data ? (data.session as ApiSession | null) : null;
      return { ok: true, session: session?.access_token && session.refresh_token ? session : null };
    }
    const message =
      typeof data === "object" && data !== null && "message" in data && typeof data.message === "string" ? data.message : null;
    return { ok: false, message };
  } catch {
    return { ok: false, message: null };
  }
}
