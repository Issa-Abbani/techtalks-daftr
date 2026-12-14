import type { Request, Response } from "express";
import { z } from "zod";
import { parse } from "../lib/validate.js";
import { listMyPayments, listPermissions, updateOrganization } from "../services/organization.services.js";

// GET /api/organizations/me
// The signed-in user's business, their own profile and what they may do.
export function getMyOrganization(_req: Request, res: Response) {
  res.json(res.locals.context);
}

const updateSchema = z
  .object({
    name: z
      .string({ error: "Enter your business name." })
      .trim()
      .min(1, { error: "Enter your business name." })
      .max(120, { error: "Use 120 characters or fewer." })
      .optional(),
    currency: z.enum(["USD", "LBP"], { error: "Currency must be USD or LBP." }).optional(),
  })
  .refine((body) => body.name !== undefined || body.currency !== undefined, {
    error: "Nothing to change.",
  });

// PATCH /api/organizations/me  (settings.manage)
export async function updateMyOrganization(req: Request, res: Response) {
  const changes = parse(updateSchema, req.body);
  const organization = await updateOrganization(res.locals.db, res.locals.context.organization.id, changes);
  res.json(organization);
}

// GET /api/permissions
// The fixed list of permissions a role can be built from.
export async function getPermissions(_req: Request, res: Response) {
  res.json(await listPermissions(res.locals.db));
}

// GET /api/organizations/me/payments  (owner only)
// The plan payments recorded for this business, newest first.
export async function getMyPayments(_req: Request, res: Response) {
  res.json(await listMyPayments(res.locals.db));
}
