import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../config/supabase.js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

interface MemberRow {
  id: string;
  email: string;
  role: "owner" | "member";
  created_at: string;
  permission_group: { id: string; name: string } | null;
}

const MEMBER_COLUMNS = "id, email, role, created_at, permission_group(id, name)";

function toMember(row: MemberRow) {
  return {
    id: row.id,
    email: row.email,
    isOwner: row.role === "owner",
    role: row.permission_group, // { id, name } or null (the owner, or a member with no role yet)
    joinedAt: row.created_at,
  };
}

export async function listMembers(db: SupabaseClient) {
  const { data, error } = await db.from("profiles").select(MEMBER_COLUMNS).order("created_at");
  if (error) throw fromPostgrestError(error);
  const members = (data as unknown as MemberRow[]).map(toMember);
  // Owner first, then everyone else in the order they joined.
  return members.sort((a, b) => Number(b.isOwner) - Number(a.isOwner));
}

async function getMemberRow(db: SupabaseClient, memberId: string) {
  const { data, error } = await db.from("profiles").select(MEMBER_COLUMNS).eq("id", memberId).maybeSingle();
  if (error) throw fromPostgrestError(error);
  if (!data) throw new HttpError(404, "That person isn't in your business.", "member_not_found");
  return data as unknown as MemberRow;
}

/** Gives a member a role, or takes their role away (roleId null: they keep their login but can do nothing). */
export async function assignRole(db: SupabaseClient, memberId: string, roleId: string | null) {
  const member = await getMemberRow(db, memberId);
  if (member.role === "owner") {
    throw new HttpError(403, "The owner can do everything and can't be given a role.", "member_is_owner");
  }

  const { error } = await db.from("profiles").update({ group_id: roleId }).eq("id", memberId);
  if (error) {
    // A role from another business fails the two-column foreign key.
    throw fromPostgrestError(error, { "23503": "That role does not exist." });
  }
  return toMember(await getMemberRow(db, memberId));
}

/**
 * Removes a member from the business and deletes their login. Each login belongs
 * to exactly one business, so a removed member's account has no other use, and
 * deleting it lets the same email be invited again later.
 */
export async function removeMember(db: SupabaseClient, memberId: string, currentUserId: string) {
  if (memberId === currentUserId) {
    throw new HttpError(400, "You can't remove yourself.", "cannot_remove_self");
  }

  const member = await getMemberRow(db, memberId);
  if (member.role === "owner") {
    throw new HttpError(403, "The owner can't be removed.", "member_is_owner");
  }

  // Delete as the signed-in user first: RLS checks members.manage again, and the
  // audit log records who removed them.
  const { data, error } = await db.from("profiles").delete().eq("id", memberId).select("id");
  if (error) throw fromPostgrestError(error);
  if (data.length === 0) throw new HttpError(403, "You don't have permission to do this.", "forbidden");

  const { error: authError } = await supabase.auth.admin.deleteUser(memberId);
  if (authError) {
    console.error("Member removed but deleting their login failed", memberId, authError);
    throw new HttpError(
      500,
      "The person was removed from your business, but their login could not be deleted. Try again in a minute.",
      "login_delete_failed"
    );
  }
}
