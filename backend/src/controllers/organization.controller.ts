import type { Request, Response } from "express";
import { z } from "zod";
import { parse } from "../lib/validate.js";
import {
  getBrand,
  listMyPayments,
  listPermissions,
  nameOf,
  updateMyName,
  updateOrganization,
} from "../services/organization.services.js";

// GET /api/organizations/me
// The signed-in user's business (with its description and colour), their own profile and name,
// and what they may do.
export async function getMyOrganization(_req: Request, res: Response) {
  const { organization, profile, permissions } = res.locals.context;
  res.json({
    organization: { ...organization, ...(await getBrand(res.locals.db, organization.id)) },
    profile: { ...profile, name: nameOf(res.locals.user) },
    permissions,
  });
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
    // An empty description clears it.
    description: z
      .string({ error: "The description must be text." })
      .trim()
      .max(300, { error: "Use 300 characters or fewer." })
      .transform((text) => text || null)
      .nullable()
      .optional(),
    brandColor: z
      .string({ error: "Use a colour like #0b6b63." })
      .regex(/^#[0-9a-fA-F]{6}$/, { error: "Use a colour like #0b6b63." })
      .nullable()
      .optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: "Nothing to change.",
  });

// PATCH /api/organizations/me  (settings.manage)
export async function updateMyOrganization(req: Request, res: Response) {
  const changes = parse(updateSchema, req.body);
  const organization = await updateOrganization(res.locals.db, res.locals.context.organization.id, changes);
  res.json(organization);
}

const nameSchema = z.object({
  name: z
    .string({ error: "Enter your name." })
    .trim()
    .min(1, { error: "Enter your name." })
    .max(80, { error: "Use 80 characters or fewer." }),
});

// PATCH /api/organizations/me/profile
// Changes the signed-in person's own name. Anyone in the business may change their own.
export async function updateMyProfile(req: Request, res: Response) {
  const { name } = parse(nameSchema, req.body);
  res.json(await updateMyName(res.locals.context.profile.id, name));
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
