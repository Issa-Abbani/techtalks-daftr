import type { Request, Response } from "express";
import { z } from "zod";
import { emailSchema, idParams, parse, uuidSchema } from "../lib/validate.js";
import {
  cancelInvitation,
  createInvitation,
  listInvitations,
  lookupInvitation,
} from "../services/invitations.services.js";

const createSchema = z.object({
  email: emailSchema,
  roleId: uuidSchema,
});

const lookupSchema = z.object({
  token: z.string({ error: "The invitation link is incomplete." }).trim().min(1).max(200),
});

const params = idParams("invitationId");

// GET /api/invitations  (members.manage)
export async function getInvitations(_req: Request, res: Response) {
  res.json(await listInvitations(res.locals.db));
}

// POST /api/invitations  (members.manage)
// Returns the invitation and its link. The link is only ever returned here, so
// the app should show it straight away for the owner to copy or share.
export async function inviteMember(req: Request, res: Response) {
  const { email, roleId } = parse(createSchema, req.body);
  const result = await createInvitation(res.locals.db, res.locals.context.organization.id, email, roleId);
  res.status(201).json(result);
}

// DELETE /api/invitations/:invitationId  (members.manage)
export async function revokeInvitation(req: Request, res: Response) {
  const { invitationId } = parse(params, req.params);
  await cancelInvitation(res.locals.db, invitationId);
  res.status(204).end();
}

// POST /api/invitations/lookup  (public)
// For the sign-up page: which business and role an invite link is for, and the
// email it was sent to. The token goes in the body to keep it out of server logs.
export async function getInvitationByToken(req: Request, res: Response) {
  const { token } = parse(lookupSchema, req.body);
  res.json(await lookupInvitation(token));
}
