import type { Request, Response } from "express";
import { z } from "zod";
import { idParams, parse, uuidSchema } from "../lib/validate.js";
import {
  editSale,
  getSale,
  listSaleDays,
  listSales,
  pageOfSale,
  recordSale,
  voidSale,
} from "../services/sales.services.js";

// Limits match the database columns: quantity numeric(12,3), prices numeric(14,2).
const decimals = (places: number) => (n: number) => Math.abs(Math.round(n * 10 ** places) - n * 10 ** places) < 1e-6;

const itemSchema = z.object({
  productId: uuidSchema,
  quantity: z
    .number({ error: "Enter a quantity." })
    .positive({ error: "Each quantity must be more than 0." })
    .lt(1e9, { error: "That quantity is too big." })
    .refine(decimals(3), { error: "Use at most 3 decimal places." }),
  // Leave out to use the product's sell price.
  unitPrice: z
    .number({ error: "Enter a price." })
    .nonnegative({ error: "A price can't be negative." })
    .lt(1e12, { error: "That price is too big." })
    .refine(decimals(2), { error: "Use at most 2 decimal places." })
    .optional(),
});

const itemsSchema = z
  .array(itemSchema, { error: "Add the products sold." })
  .min(1, { error: "A sale needs at least one product." })
  .max(200, { error: "A sale can have at most 200 lines." });

const soldAtSchema = z.iso.datetime({ offset: true, error: "Use an ISO date and time, like 2026-12-09T14:30:00Z." });
const reasonSchema = z.string().trim().max(300, { error: "Use 300 characters or fewer." });

const createSchema = z.object({
  items: itemsSchema,
  soldAt: soldAtSchema.optional(),
  // Needed only when the business has more than one location.
  locationId: uuidSchema.optional(),
});

const editSchema = z.object({
  items: itemsSchema,
  soldAt: soldAtSchema.optional(),
  reason: reasonSchema.optional(),
});

const voidSchema = z
  .object({ reason: reasonSchema.optional() })
  .optional()
  .transform((body) => body ?? {});

const filterSchema = z.object({
  search: z.string().max(100).optional(),
  day: z.iso.date({ error: "Use a day like 2026-12-09." }).optional(),
  status: z.enum(["completed", "void"], { error: "Status must be completed or void." }).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});

const listSchema = filterSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
});

const params = idParams("saleId");

// GET /api/sales?page=1&pageSize=10&search=&day=YYYY-MM-DD&status=completed|void
export async function getSales(req: Request, res: Response) {
  const { page, pageSize, ...filter } = parse(listSchema, req.query);
  res.json(await listSales(res.locals.db, filter, page, pageSize));
}

// GET /api/sales/days?status=
export async function getSaleDays(req: Request, res: Response) {
  const { status } = parse(filterSchema.pick({ status: true }), req.query);
  res.json(await listSaleDays(res.locals.db, status));
}

// GET /api/sales/:saleId
export async function getSaleById(req: Request, res: Response) {
  const { saleId } = parse(params, req.params);
  res.json(await getSale(res.locals.db, saleId));
}

// GET /api/sales/:saleId/page?pageSize=10&search=&day=&status=
// { page: n } for the list page the sale is on with these filters, or { page: null }.
export async function getSalePage(req: Request, res: Response) {
  const { saleId } = parse(params, req.params);
  const { pageSize, ...filter } = parse(filterSchema, req.query);
  res.json({ page: await pageOfSale(res.locals.db, saleId, filter, pageSize) });
}

// POST /api/sales  (sales.create)
export async function createSale(req: Request, res: Response) {
  const input = parse(createSchema, req.body);
  res.status(201).json(await recordSale(res.locals.db, input));
}

// PUT /api/sales/:saleId  (sales.create and sales.void)
// Replaces the sale's items: the old sale is cancelled and a corrected one is
// recorded. The response is the corrected sale, with a new id and replacesSaleId.
export async function updateSale(req: Request, res: Response) {
  const { saleId } = parse(params, req.params);
  const input = parse(editSchema, req.body);
  res.json(await editSale(res.locals.db, saleId, input));
}

// DELETE /api/sales/:saleId  (sales.void)  body: { reason? }
// Cancels the sale ("void") and puts its products back in stock. Sales are kept
// for the record, so the response is the cancelled sale.
export async function cancelSale(req: Request, res: Response) {
  const { saleId } = parse(params, req.params);
  const { reason } = parse(voidSchema, req.body);
  res.json(await voidSale(res.locals.db, saleId, reason));
}
