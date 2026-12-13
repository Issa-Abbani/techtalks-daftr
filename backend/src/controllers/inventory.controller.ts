import type { Request, Response } from "express";
import { z } from "zod";
import { idParams, parse, uuidSchema } from "../lib/validate.js";
import {
  adjustStock,
  listStockChanges,
  archiveProduct,
  countByCategory,
  createCategory,
  deleteCategories,
  getProduct,
  listCategories,
  listProducts,
  newBarcode,
  NO_CATEGORY,
  pageOfProduct,
  renameCategory,
  saveProduct,
  UNITS,
} from "../services/inventory.services.js";

// Limits match the database columns: amounts numeric(12,3), prices numeric(14,2).
const hasDecimals = (places: number) => (n: number) =>
  Math.abs(Math.round(n * 10 ** places) - n * 10 ** places) < 1e-6;

const amount = z
  .number({ error: "Enter a number." })
  .nonnegative({ error: "Can't be negative." })
  .lt(1e9, { error: "That number is too big." })
  .refine(hasDecimals(3), { error: "Use at most 3 decimal places." });

const price = z
  .number({ error: "Enter a price." })
  .nonnegative({ error: "A price can't be negative." })
  .lt(1e12, { error: "That price is too big." })
  .refine(hasDecimals(2), { error: "Use at most 2 decimal places." });

/** Units you can only have whole amounts of: 2.5 kg makes sense, 2.5 boxes doesn't. */
const WHOLE_UNITS = new Set(["pcs", "packs", "boxes"]);

// The whole product, as the product form sends it (ProductDetails in frontend/lib/products.ts).
// There are no defaults: every save says what the product is, so nothing is reset by accident.
const productSchema = z
  .object({
    name: z
      .string({ error: "Enter the product's name." })
      .trim()
      .min(1, { error: "Enter the product's name." })
      .max(200, { error: "Use 200 characters or fewer." }),
    sku: z
      .string()
      .trim()
      .max(64, { error: "Use 64 characters or fewer." })
      .nullable()
      .transform((sku) => sku || null),
    category: z.union(
      [
        z.object({ id: uuidSchema }).strict(),
        z.object({
          newName: z
            .string()
            .trim()
            .min(1, { error: "Enter the category's name." })
            .max(60, { error: "Use 60 characters or fewer." }),
        }).strict(),
      ],
      { error: 'Choose a category: {"id": "..."} or {"newName": "..."}.' }
    ),
    unit: z.enum(UNITS, { error: `Unit must be one of: ${UNITS.join(", ")}.` }),
    quantity: amount.optional(),
    reorderLevel: amount.nullable(),
    unitCost: price.optional(),
    unitPrice: price,
    expiresOn: z.iso.date({ error: "Use a date like 2026-12-31." }).nullable(),
    locationId: uuidSchema.optional(),
  })
  .superRefine((product, context) => {
    if (!WHOLE_UNITS.has(product.unit)) return;
    for (const field of ["quantity", "reorderLevel"] as const) {
      const value = product[field];
      if (value !== undefined && value !== null && !Number.isInteger(value)) {
        context.addIssue({ code: "custom", path: [field], message: `Use a whole number for ${product.unit}.` });
      }
    }
  });

const filterSchema = z.object({
  search: z.string().max(200).optional(),
  // "all" (or nothing) for every category and "none" for products without one, like the frontend's filter.
  categoryId: z
    .union([z.literal("all"), z.literal(NO_CATEGORY), uuidSchema])
    .optional()
    .transform((id) => (id === "all" ? undefined : id)),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});

const listSchema = filterSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
});

const STOCK_CHANGE_TYPES = ["initial", "restock", "adjustment", "waste"] as const;

const stockHistorySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().max(200).optional(),
  // "all" (or nothing) for every type, like the frontend's filter.
  type: z
    .union([z.literal("all"), z.enum(STOCK_CHANGE_TYPES)], { error: "Type must be all, initial, restock, adjustment or waste." })
    .optional()
    .transform((type) => (type === "all" ? undefined : type)),
});

const stockChangeSchema = z
  .object({
    productId: uuidSchema,
    locationId: uuidSchema.optional(),
    type: z.enum(STOCK_CHANGE_TYPES, {
      error: "Type must be initial, restock, adjustment or waste.",
    }),
    quantityDelta: z
      .number({ error: "Enter the quantity." })
      .refine((n) => n !== 0, { error: "Enter a quantity other than 0." })
      .refine((n) => Math.abs(n) < 1e9, { error: "That quantity is too big." })
      .refine(hasDecimals(3), { error: "Use at most 3 decimal places." }),
    reason: z.string().trim().max(300, { error: "Use 300 characters or fewer." }).optional(),
  })
  .superRefine(({ type, quantityDelta }, context) => {
    if ((type === "initial" || type === "restock") && quantityDelta < 0) {
      context.addIssue({ code: "custom", path: ["quantityDelta"], message: "Stock coming in must be a positive number." });
    }
    if (type === "waste" && quantityDelta > 0) {
      context.addIssue({ code: "custom", path: ["quantityDelta"], message: "Waste must be a negative number." });
    }
  });

const params = idParams("productId");

// GET /api/inventory?page=1&pageSize=10&search=&categoryId=all|<id>
// { items, total, page, pageCount }, products by name.
export async function getProducts(req: Request, res: Response) {
  const { page, pageSize, ...filter } = parse(listSchema, req.query);
  res.json(await listProducts(res.locals.db, filter, page, pageSize));
}

// GET /api/inventory/:productId
export async function getProductById(req: Request, res: Response) {
  const { productId } = parse(params, req.params);
  res.json(await getProduct(res.locals.db, productId));
}

// GET /api/inventory/:productId/page?pageSize=10&search=&categoryId=
// { page: n } for the list page the product is on with these filters, or { page: null }.
export async function getProductPage(req: Request, res: Response) {
  const { productId } = parse(params, req.params);
  const { pageSize, ...filter } = parse(filterSchema, req.query);
  res.json({ page: await pageOfProduct(res.locals.db, productId, filter, pageSize) });
}

// POST /api/inventory  (products.edit; stock.adjust for a quantity; owner for unitCost)
// { product, newCategory } — newCategory is set when this save created the category.
export async function createProduct(req: Request, res: Response) {
  const input = parse(productSchema, req.body);
  res.status(201).json(await saveProduct(res.locals.db, null, input));
}

// PUT /api/inventory/:productId  (as POST)
// Replaces the product. Leave out unitCost to keep the cost, quantity to keep the stock.
export async function updateProduct(req: Request, res: Response) {
  const { productId } = parse(params, req.params);
  const input = parse(productSchema, req.body);
  res.json(await saveProduct(res.locals.db, productId, input));
}

// DELETE /api/inventory/:productId  (products.edit and products.delete)
// Archives the product: it leaves the list, its sales stay.
export async function deleteProduct(req: Request, res: Response) {
  const { productId } = parse(params, req.params);
  await archiveProduct(res.locals.db, productId);
  res.status(204).end();
}

// GET /api/inventory/stock-adjustments?page=1&pageSize=10&search=&type=all|restock|...
// The stock changes recorded by hand (not sales), newest first: { items, total, page, pageCount }.
export async function getStockChanges(req: Request, res: Response) {
  const { page, pageSize, ...filter } = parse(stockHistorySchema, req.query);
  res.json(await listStockChanges(res.locals.db, filter, page, pageSize));
}

// POST /api/inventory/stock-adjustments  (stock.adjust)
// { productId, type, quantityDelta, reason?, locationId? } -> the product with its new quantity.
export async function createStockAdjustment(req: Request, res: Response) {
  const input = parse(stockChangeSchema, req.body);
  res.json(await adjustStock(res.locals.db, input));
}

// POST /api/inventory/barcodes  (products.edit)
// { barcode }: one of the shop's own EAN-13 codes, never handed out before.
export async function createBarcode(_req: Request, res: Response) {
  res.status(201).json({ barcode: await newBarcode(res.locals.db) });
}

// GET /api/categories
export async function getCategories(_req: Request, res: Response) {
  res.json(await listCategories(res.locals.db));
}

const categoryNameSchema = z.object({
  name: z
    .string({ error: "Enter the category's name." })
    .trim()
    .min(1, { error: "Enter the category's name." })
    .max(60, { error: "Use 60 characters or fewer." }),
});

const categoryParams = idParams("categoryId");

const deleteCategoriesSchema = z.object({
  ids: z.array(uuidSchema).min(1, { error: "Choose at least one category." }).max(500),
});

// GET /api/categories/counts
// { [categoryId]: n } products in each category; "none" counts products without one.
export async function getCategoryCounts(_req: Request, res: Response) {
  res.json(await countByCategory(res.locals.db));
}

// POST /api/categories  (products.edit)  { name } -> 201 { id, name }
// 409 category_taken, with details.existing, if another category has this name.
export async function createCategoryHandler(req: Request, res: Response) {
  const { name } = parse(categoryNameSchema, req.body);
  res.status(201).json(await createCategory(res.locals.db, res.locals.context.organization.id, name));
}

// PUT /api/categories/:categoryId  (products.edit)  { name } -> { id, name }
export async function renameCategoryHandler(req: Request, res: Response) {
  const { categoryId } = parse(categoryParams, req.params);
  const { name } = parse(categoryNameSchema, req.body);
  res.json(await renameCategory(res.locals.db, categoryId, name));
}

// DELETE /api/categories  (products.edit)  { ids: [...] } -> { deleted: n }
// Their products stay, without a category.
export async function deleteCategoriesHandler(req: Request, res: Response) {
  const { ids } = parse(deleteCategoriesSchema, req.body);
  res.json({ deleted: await deleteCategories(res.locals.db, ids) });
}
