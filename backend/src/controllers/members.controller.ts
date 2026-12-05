import type { Request, Response } from "express";
import { z } from "zod";
import { idParams, parse, uuidSchema } from "../lib/validate.js";
import { assignRole, listMembers, removeMember } from "../services/members.services.js";

const params = idParams("memberId");

const assignSchema = z.object({
  // null takes the member's role away: they keep their login but can't do anything.
  roleId: z.union([uuidSchema, z.null()], { error: "Choose a role, or null to remove it." }),
});

// GET /api/members
export async function getMembers(_req: Request, res: Response) {
  res.json(await listMembers(res.locals.db));
}

// PATCH /api/members/:memberId  (members.manage)
export async function updateMember(req: Request, res: Response) {
  const { memberId } = parse(params, req.params);
  const { roleId } = parse(assignSchema, req.body);
  res.json(await assignRole(res.locals.db, memberId, roleId));
}

// DELETE /api/members/:memberId  (members.manage)
export async function deleteMember(req: Request, res: Response) {
  const { memberId } = parse(params, req.params);
  await removeMember(res.locals.db, memberId, res.locals.user.id);
  res.status(204).end();
}
