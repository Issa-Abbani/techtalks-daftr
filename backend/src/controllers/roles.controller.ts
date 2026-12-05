import type { Request, Response } from "express";
import { z } from "zod";
import { PERMISSIONS } from "../lib/context.js";
import { idParams, parse } from "../lib/validate.js";
import { deleteRole, getRole, listRoles, saveRole } from "../services/roles.services.js";

const roleSchema = z.object({
  name: z
    .string({ error: "Enter a role name." })
    .trim()
    .min(1, { error: "Enter a role name." })
    .max(60, { error: "Use 60 characters or fewer." }),
  description: z.string().trim().max(300, { error: "Use 300 characters or fewer." }).nullish(),
  permissions: z
    .array(z.enum(PERMISSIONS, { error: "Unknown permission." }), { error: "Choose the role's permissions." })
    // Duplicates are harmless; drop them.
    .transform((keys) => [...new Set(keys)]),
});

const params = idParams("roleId");

// GET /api/roles
export async function getRoles(_req: Request, res: Response) {
  res.json(await listRoles(res.locals.db));
}

// GET /api/roles/:roleId
export async function getRoleById(req: Request, res: Response) {
  const { roleId } = parse(params, req.params);
  res.json(await getRole(res.locals.db, roleId));
}

// POST /api/roles  (members.manage)
export async function createRole(req: Request, res: Response) {
  const input = parse(roleSchema, req.body);
  res.status(201).json(await saveRole(res.locals.db, null, input));
}

// PUT /api/roles/:roleId  (members.manage)
// Replaces the role's name, description and whole permission list.
export async function updateRole(req: Request, res: Response) {
  const { roleId } = parse(params, req.params);
  const input = parse(roleSchema, req.body);
  res.json(await saveRole(res.locals.db, roleId, input));
}

// DELETE /api/roles/:roleId  (members.manage)
// Fails with 409 while members still have this role.
export async function removeRole(req: Request, res: Response) {
  const { roleId } = parse(params, req.params);
  await deleteRole(res.locals.db, roleId);
  res.status(204).end();
}
