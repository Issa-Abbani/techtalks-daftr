import type { Request, Response } from "express";
import { z } from "zod";
import { adminOpenForTesting } from "../middleware/admin.middleware.js";
import { idParams, parse } from "../lib/validate.js";
import {
  BUSINESS_STATUSES,
  changePlan,
  changeStatus,
  getBusiness,
  listBusinesses,
  PLANS,
  type StatusAction,
} from "../services/admin.services.js";

const listQuery = z.object({
  status: z.enum(BUSINESS_STATUSES, { error: "Unknown status." }).default("pending"),
  search: z.string().trim().max(100, { error: "Use 100 characters or fewer." }).default(""),
  page: z.coerce.number({ error: "Page must be a number." }).int().min(1).max(10000).default(1),
});

const reasonBody = z
  .object({
    reason: z.string().trim().max(500, { error: "Use 500 characters or fewer." }).nullish(),
  })
  .default({});

const planBody = z.object({ plan: z.enum(PLANS, { error: "Plan must be starter, business or plus." }) });

const businessParams = idParams("businessId");

// GET /api/admin/me: 200 for a platform admin (everyone else gets 404 from the middleware).
export function getAdminMe(_req: Request, res: Response) {
  res.json({ admin: true, openForTesting: adminOpenForTesting() });
}

// GET /api/admin/businesses?status=pending&search=&page=1
export async function getBusinesses(req: Request, res: Response) {
  const { status, search, page } = parse(listQuery, req.query);
  res.json(await listBusinesses(status, search, page));
}

// GET /api/admin/businesses/:businessId
export async function getBusinessById(req: Request, res: Response) {
  const { businessId } = parse(businessParams, req.params) as { businessId: string };
  res.json(await getBusiness(businessId));
}

// POST /api/admin/businesses/:businessId/{approve|decline|suspend|unsuspend}  { reason? }
export function statusAction(action: StatusAction) {
  return async (req: Request, res: Response) => {
    const { businessId } = parse(businessParams, req.params) as { businessId: string };
    const { reason } = parse(reasonBody, req.body ?? {});
    // Only decline and suspend keep a reason.
    const kept = action === "decline" || action === "suspend" ? reason || null : null;
    res.json(await changeStatus(businessId, action, kept, res.locals.user.id));
  };
}

// PATCH /api/admin/businesses/:businessId/plan  { plan }
export async function setPlan(req: Request, res: Response) {
  const { businessId } = parse(businessParams, req.params) as { businessId: string };
  const { plan } = parse(planBody, req.body);
  res.json(await changePlan(businessId, plan));
}
