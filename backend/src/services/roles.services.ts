import type { SupabaseClient } from "@supabase/supabase-js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

// In the API a "role" is a permission group (table permission_group): a named set
// of permissions the owner gives to members.

interface RoleInput {
  name: string;
  description?: string | null;
  permissions: string[];
}

interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  group_permission: { permission_key: string }[];
  profiles: { id: string }[];
}

const ROLE_COLUMNS = "id, name, description, created_at, updated_at, group_permission(permission_key), profiles(id)";

function toRole(row: RoleRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    permissions: row.group_permission.map((gp) => gp.permission_key).sort(),
    memberCount: row.profiles.length,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listRoles(db: SupabaseClient) {
  const { data, error } = await db.from("permission_group").select(ROLE_COLUMNS).order("name");
  if (error) throw fromPostgrestError(error);
  return (data as RoleRow[]).map(toRole);
}

export async function getRole(db: SupabaseClient, roleId: string) {
  const { data, error } = await db.from("permission_group").select(ROLE_COLUMNS).eq("id", roleId).maybeSingle();
  if (error) throw fromPostgrestError(error);
  if (!data) throw new HttpError(404, "That role does not exist.", "role_not_found");
  return toRole(data as RoleRow);
}

/** Creates (roleId null) or updates a role and replaces its permissions, in one transaction. */
export async function saveRole(db: SupabaseClient, roleId: string | null, input: RoleInput) {
  const { data, error } = await db.rpc("save_role", {
    p_role_id: roleId,
    p_name: input.name,
    p_description: input.description ?? null,
    p_permissions: input.permissions,
  });
  if (error) throw fromPostgrestError(error, { "23505": "A role with this name already exists." });
  return getRole(db, data as string);
}

export async function deleteRole(db: SupabaseClient, roleId: string) {
  const { data, error } = await db.from("permission_group").delete().eq("id", roleId).select("id");
  if (error) {
    throw fromPostgrestError(error, {
      "23503": "This role still has members. Move them to another role first.",
    });
  }
  if (data.length === 0) throw new HttpError(404, "That role does not exist.", "role_not_found");
}
