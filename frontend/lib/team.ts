import { isEmail } from "@/components/auth/validation";
import { normalizeName } from "@/lib/products";

/*
 * The Team page's data, shaped like the backend's /api/members, /api/invitations and /api/roles
 * (backend/src/services). A role is a named set of permissions the owner gives to people; the
 * owner can do everything and has no role.
 */

/** Every permission, in the order the role form lists them (supabase permissions seed). */
export const PERMISSIONS = [
  "products.view",
  "products.edit",
  "products.delete",
  "stock.adjust",
  "sales.create",
  "sales.void",
  "reports.view",
  "members.manage",
  "settings.manage",
  "assistant.use",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** The database's limits (permission_group.name and .description). */
export const ROLE_NAME_MAX = 60;
export const ROLE_DESCRIPTION_MAX = 300;

export type RoleRef = { id: string; name: string };

export type Role = RoleRef & {
  description: string | null;
  permissions: Permission[];
  /** How many people have this role. */
  memberCount: number;
};

export type Member = {
  id: string;
  email: string;
  isOwner: boolean;
  /** The role, or null: the owner, or someone whose role was taken away (they can do nothing). */
  role: RoleRef | null;
  /** When they joined (an ISO time). */
  joinedAt: string;
};

export type Invitation = {
  id: string;
  email: string;
  role: RoleRef | null;
  /** When the link stops working (an ISO time). */
  expiresAt: string;
  isExpired: boolean;
};

/** "No role" in the role lists: the person keeps their login but can do nothing. (Role ids are UUIDs, never this.) */
export const NO_ROLE = "none";

/* ---------- The role form ---------- */

export type RoleFormValues = { name: string; description: string; permissions: Permission[] };
export type RoleInput = { name: string; description: string | null; permissions: Permission[] };
export type RoleFormErrors = { name?: "required" | "tooLong" | "taken"; permissions?: "required" };

/** Two roles can't share a name: the database compares them trimmed, ignoring case. */
export function findRole(roles: RoleRef[], name: string, exceptId?: string) {
  const wanted = normalizeName(name);
  return roles.find((role) => role.id !== exceptId && normalizeName(role.name) === wanted);
}

export function validateRole(
  values: RoleFormValues,
  roles: RoleRef[],
  exceptId?: string
): { errors: RoleFormErrors; existing?: RoleRef } | { role: RoleInput } {
  const name = values.name.trim().replace(/\s+/g, " ");
  const errors: RoleFormErrors = {};
  const existing = name ? findRole(roles, name, exceptId) : undefined;
  if (!name) errors.name = "required";
  else if (name.length > ROLE_NAME_MAX) errors.name = "tooLong";
  else if (existing) errors.name = "taken";
  // A role with no permissions lets its people do nothing: that's what "No role" is for.
  if (values.permissions.length === 0) errors.permissions = "required";
  if (errors.name || errors.permissions) return { errors, existing };

  return {
    role: {
      name,
      description: values.description.trim() || null,
      // Kept in the form's order, like the backend's sorted list.
      permissions: PERMISSIONS.filter((key) => values.permissions.includes(key)),
    },
  };
}

/* ---------- The invite form ---------- */

export type InviteFormErrors = { email?: "required" | "invalid" | "member"; roleId?: "required" };

export function validateInvite(
  values: { email: string; roleId: string },
  roles: RoleRef[],
  members: Member[]
): { errors: InviteFormErrors } | { email: string; roleId: string } {
  const email = values.email.trim().toLowerCase();
  const errors: InviteFormErrors = {};
  if (!email) errors.email = "required";
  else if (!isEmail(email)) errors.email = "invalid";
  // Each login belongs to one business: someone already in the team can't be invited again.
  else if (members.some((member) => member.email.toLowerCase() === email)) errors.email = "member";
  if (!roles.some((role) => role.id === values.roleId)) errors.roleId = "required";
  return errors.email || errors.roleId ? { errors } : { email, roleId: values.roleId };
}
