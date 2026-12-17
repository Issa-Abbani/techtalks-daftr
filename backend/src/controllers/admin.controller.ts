import type { Request, Response } from "express";
import { z } from "zod";
import { adminOpenForTesting } from "../middleware/admin.middleware.js";
import { passwordProblems } from "../lib/password.js";
import { emailSchema, idParams, parse, uuidSchema } from "../lib/validate.js";
import {
  BUSINESS_STATUSES,
  changePlan,
  changeStatus,
  createBusiness,
  CURRENCIES,
  getBusiness,
  listBusinesses,
  listExpiring,
  PAID_PLANS,
  PAYMENT_METHODS,
  PLANS,
  recordPayment,
  setAssistantEnabled,
  voidPayment,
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

const newBusinessBody = z
  .object({
    name: z.string({ error: "Enter the business name." }).trim().min(1, { error: "Enter the business name." }).max(120, { error: "Use 120 characters or fewer." }),
    ownerEmail: emailSchema,
    password: z.string({ error: "Enter a password." }),
    currency: z.enum(CURRENCIES, { error: "Currency must be USD or LBP." }).default("USD"),
  })
  // The same password rules as signing up.
  .superRefine((b, ctx) => {
    for (const message of passwordProblems(b.password, b.ownerEmail)) ctx.addIssue({ code: "custom", message, path: ["password"] });
  });

const businessParams = idParams("businessId");
const paymentParams = z.object({ businessId: uuidSchema, paymentId: uuidSchema });

const isoDate = z.iso.date({ error: "Use a date like 2026-12-14." });

const paymentBody = z.object({
  plan: z.enum(PAID_PLANS, { error: "Plan must be business or plus." }),
  months: z.coerce.number({ error: "Months must be a number." }).int().min(1, { error: "At least 1 month." }).max(24, { error: "At most 24 months." }),
  amount: z.coerce
    .number({ error: "Amount must be a number." })
    .positive({ error: "Amount must be more than 0." })
    .max(999_999_999, { error: "That amount is too large." })
    .refine((n) => Math.round(n * 100) === n * 100, { error: "Use at most 2 decimals." }),
  currency: z.enum(CURRENCIES, { error: "Currency must be USD or LBP." }),
  method: z.enum(PAYMENT_METHODS, { error: "Method must be cash, omt, whish, bank or other." }),
  reference: z.string().trim().max(100, { error: "Use 100 characters or fewer." }).nullish().transform((v) => v || null),
  note: z.string().trim().max(500, { error: "Use 500 characters or fewer." }).nullish().transform((v) => v || null),
  // Defaults to today (the server's date, which is the database's).
  paidOn: isoDate.optional(),
});

const expiringQuery = z.object({
  days: z.coerce.number({ error: "Days must be a number." }).int().min(0).max(60).default(7),
});

// GET /api/admin/me: 200 for a platform admin (everyone else gets 404 from the middleware).
export function getAdminMe(_req: Request, res: Response) {
  res.json({ admin: true, openForTesting: adminOpenForTesting() });
}

// GET /api/admin/businesses?status=pending&search=&page=1
export async function getBusinesses(req: Request, res: Response) {
  const { status, search, page } = parse(listQuery, req.query);
  res.json(await listBusinesses(status, search, page));
}

// POST /api/admin/businesses  { name, ownerEmail, password, currency? }
// A business and its owner's login, confirmed and approved: the owner can log in straight away.
export async function postBusiness(req: Request, res: Response) {
  res.status(201).json(await createBusiness(parse(newBusinessBody, req.body)));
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

// POST /api/admin/businesses/:businessId/payments  { plan, months, amount, currency, method, reference?, note?, paidOn? }
export async function addPayment(req: Request, res: Response) {
  const { businessId } = parse(businessParams, req.params) as { businessId: string };
  const input = parse(paymentBody, req.body);
  const paidOn = input.paidOn ?? new Date().toISOString().slice(0, 10);
  res.status(201).json(await recordPayment(businessId, { ...input, paidOn }, res.locals.user.id));
}

// POST /api/admin/businesses/:businessId/payments/:paymentId/void  { reason? }
export async function voidPaymentById(req: Request, res: Response) {
  const { businessId, paymentId } = parse(paymentParams, req.params) as { businessId: string; paymentId: string };
  const { reason } = parse(reasonBody, req.body ?? {});
  res.json(await voidPayment(businessId, paymentId, reason || null, res.locals.user.id));
}

// GET /api/admin/expiring?days=7: who to call about renewing.
export async function getExpiring(req: Request, res: Response) {
  const { days } = parse(expiringQuery, req.query);
  res.json(await listExpiring(days));
}

// PATCH /api/admin/businesses/:businessId/assistant  { enabled }
export async function setAssistant(req: Request, res: Response) {
  const { businessId } = parse(businessParams, req.params) as { businessId: string };
  const { enabled } = parse(z.object({ enabled: z.boolean({ error: "enabled must be true or false." }) }), req.body);
  res.json(await setAssistantEnabled(businessId, enabled));
}

// PATCH /api/admin/businesses/:businessId/plan  { plan }
export async function setPlan(req: Request, res: Response) {
  const { businessId } = parse(businessParams, req.params) as { businessId: string };
  const { plan } = parse(planBody, req.body);
  res.json(await changePlan(businessId, plan));
}
