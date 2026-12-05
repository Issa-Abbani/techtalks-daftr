import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../config/supabase.js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

// Invitations are links, not emails: the owner shares the link (WhatsApp, SMS,
// email) and the person signs up from it. Only a hash of the token is stored, so
// the link is shown once, when the invitation is created.

interface InvitationRow {
  id: string;
  email: string;
  expires_at: string;
  created_at: string;
  invited_by: string | null;
  permission_group: { id: string; name: string } | null;
}

const INVITATION_COLUMNS = "id, email, expires_at, created_at, invited_by, permission_group(id, name)";

function toInvitation(row: InvitationRow) {
  return {
    id: row.id,
    email: row.email,
    role: row.permission_group,
    invitedBy: row.invited_by,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    isExpired: new Date(row.expires_at) <= new Date(),
  };
}

/** Same hash as private.hash_token() in the database. */
function hashToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** The sign-up link for an invitation token. /signup redirects to the visitor's language. */
export function inviteUrl(token: string) {
  const base = (process.env.FRONTEND_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/signup?invite=${encodeURIComponent(token)}`;
}

/** Open invitations (not yet accepted), newest first. Expired ones are included and flagged. */
export async function listInvitations(db: SupabaseClient) {
  const { data, error } = await db
    .from("org_invitation")
    .select(INVITATION_COLUMNS)
    .is("accepted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw fromPostgrestError(error);
  return (data as unknown as InvitationRow[]).map(toInvitation);
}

/** Creates an invitation (replacing any open one for the same email) and returns it with its link. */
export async function createInvitation(db: SupabaseClient, orgId: string, email: string, roleId: string) {
  const { data: token, error } = await db.rpc("create_invitation", { p_email: email, p_group_id: roleId });
  if (error) throw fromPostgrestError(error);

  const { data, error: readError } = await db
    .from("org_invitation")
    .select(INVITATION_COLUMNS)
    .eq("org_id", orgId)
    .eq("email", email)
    .is("accepted_at", null)
    .single();
  if (readError) throw fromPostgrestError(readError);

  return { invitation: toInvitation(data as unknown as InvitationRow), inviteUrl: inviteUrl(token as string) };
}

export async function cancelInvitation(db: SupabaseClient, invitationId: string) {
  const { data, error } = await db
    .from("org_invitation")
    .delete()
    .eq("id", invitationId)
    .is("accepted_at", null)
    .select("id");
  if (error) throw fromPostgrestError(error);
  if (data.length === 0) throw new HttpError(404, "That invitation does not exist.", "invitation_not_found");
}

/**
 * What the sign-up page shows for an invite link ("Join Buzzy Beans as Cashier").
 * Runs before the person has an account, so it uses the admin client; it only
 * answers for a valid, open, unexpired token and reveals nothing else.
 */
export async function lookupInvitation(token: string) {
  const { data, error } = await supabase
    .from("org_invitation")
    .select("email, expires_at, accepted_at, organization(name), permission_group(name)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw fromPostgrestError(error);

  const row = data as unknown as {
    email: string;
    expires_at: string;
    accepted_at: string | null;
    organization: { name: string } | null;
    permission_group: { name: string } | null;
  } | null;

  if (!row || row.accepted_at || new Date(row.expires_at) <= new Date()) {
    throw new HttpError(404, "This invitation is invalid or has expired. Ask for a new one.", "invitation_invalid");
  }

  return {
    email: row.email,
    organizationName: row.organization?.name ?? null,
    roleName: row.permission_group?.name ?? null,
    expiresAt: row.expires_at,
  };
}
