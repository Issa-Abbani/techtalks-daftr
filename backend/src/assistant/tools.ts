import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "../config/supabase.js";
import type { Permission, RequestContext } from "../lib/context.js";
import { HttpError } from "../lib/http-error.js";
import { getProduct, listCategories, listProducts, UNITS } from "../services/inventory.services.js";
import { listSales } from "../services/sales.services.js";
import { LIMITS } from "./config.js";
import type { ToolDefinition } from "./model.js";

/*
 * The only things the assistant can do. There's no free-form database access: each tool is a
 * fixed, narrow action that runs as the signed-in person (their Supabase client, so the
 * database's row-level security and permission checks apply too), and checks their permissions
 * first. Three tools write nothing: they save a *proposal* that the person confirms or cancels in
 * the app (proposals.ts). Costs and profit never reach the model.
 */

export interface ToolContext {
  db: SupabaseClient;
  context: RequestContext;
}

export interface ToolOutcome {
  /** What the model reads back. */
  result: unknown;
  /** A proposal the app shows with Confirm and Cancel. */
  proposal?: Proposal;
}

export type ProposalKind = "record_sale" | "create_product" | "create_category";

export interface Proposal {
  id: string;
  kind: ProposalKind;
  /** What the confirm card shows; the same thing that will be saved. */
  summary: Record<string, unknown>;
  expiresAt: string;
}

interface Tool<Input> {
  definition: ToolDefinition;
  input: z.ZodType<Input>;
  /** Any one of these lets the person use it. */
  permissions: Permission[];
  run(input: Input, ctx: ToolContext): Promise<ToolOutcome>;
}

const SEE_PRODUCTS: Permission[] = ["products.view", "sales.create", "stock.adjust"];
const SEE_SALES: Permission[] = ["sales.create", "sales.void", "reports.view"];

const isoDay = z.iso.date();

/** A product as the model sees it: no cost price, ever. */
function productForModel(p: { id: string; name: string; sku: string | null; categoryId: string | null; unit: string; quantity: number; reorderLevel: number | null; unitPrice: number; expiresOn: string | null }) {
  return {
    productId: p.id,
    name: p.name,
    barcode: p.sku,
    categoryId: p.categoryId,
    unit: p.unit,
    inStock: p.quantity,
    reorderLevel: p.reorderLevel,
    price: p.unitPrice,
    expiresOn: p.expiresOn,
  };
}

async function rpc<T>(db: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new HttpError(400, error.message, error.hint || "tool_failed");
  return data as T;
}

/** Saves a proposal for this person, to confirm within LIMITS.proposalMinutes. */
async function propose(ctx: ToolContext, kind: ProposalKind, payload: unknown, summary: Record<string, unknown>): Promise<ToolOutcome> {
  const { data, error } = await supabase
    .from("assistant_proposal")
    .insert({ org_id: ctx.context.organization.id, user_id: ctx.context.profile.id, kind, payload })
    .select("id, expires_at")
    .single();
  if (error) throw new HttpError(500, "Couldn't save the proposal.", "proposal_failed");
  const proposal: Proposal = { id: data.id, kind, summary, expiresAt: data.expires_at };
  return {
    proposal,
    result: {
      proposalId: data.id,
      status: "shown to the person with Confirm and Cancel buttons; nothing is saved until they confirm",
      summary,
    },
  };
}

const tools = {
  search_products: {
    definition: {
      name: "search_products",
      description:
        "Find products in this shop by name or barcode (empty query: the first products alphabetically). Returns id, name, barcode, category id, unit, how many are in stock, reorder level, selling price and expiry date. Use the productId it returns when proposing a sale.",
      input_schema: {
        type: "object",
        properties: { query: { type: "string", description: "Part of the product's name or its barcode. Empty for all." } },
        required: ["query"],
        additionalProperties: false,
      },
    },
    input: z.object({ query: z.string().max(100) }).strict(),
    permissions: SEE_PRODUCTS,
    async run({ query }, { db }) {
      const page = await listProducts(db, { search: query }, 1, LIMITS.toolRows);
      return { result: { total: page.total, shown: page.items.length, products: page.items.map(productForModel) } };
    },
  } satisfies Tool<{ query: string }>,

  list_categories: {
    definition: {
      name: "list_categories",
      description: "The shop's product categories, with their ids.",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
    },
    input: z.object({}).strict(),
    permissions: SEE_PRODUCTS,
    async run(_input, { db }) {
      return { result: { categories: await listCategories(db) } };
    },
  } satisfies Tool<Record<string, never>>,

  low_stock: {
    definition: {
      name: "low_stock",
      description: "Products at or below their reorder level, or out of stock, lowest first (at most 50).",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
    },
    input: z.object({}).strict(),
    permissions: SEE_PRODUCTS,
    async run(_input, { db }) {
      return { result: { products: await rpc(db, "low_stock_products") } };
    },
  } satisfies Tool<Record<string, never>>,

  sales_report: {
    definition: {
      name: "sales_report",
      description:
        "Totals for completed sales between two days (Lebanese calendar days, both included, at most a year apart): number of sales, takings, items sold, the 10 best products by takings, and each day's totals. Always use this for any total, count, average or ranking: never add up sales yourself.",
      input_schema: {
        type: "object",
        properties: {
          from: { type: "string", description: "First day, YYYY-MM-DD." },
          to: { type: "string", description: "Last day, YYYY-MM-DD." },
        },
        required: ["from", "to"],
        additionalProperties: false,
      },
    },
    input: z.object({ from: isoDay, to: isoDay }).strict(),
    permissions: ["reports.view"],
    async run({ from, to }, { db }) {
      return { result: await rpc(db, "sales_report", { p_from: from, p_to: to }) };
    },
  } satisfies Tool<{ from: string; to: string }>,

  recent_sales: {
    definition: {
      name: "recent_sales",
      description:
        "The latest completed sales, newest first, optionally on one day: time, total, and each line's product, quantity and price. People who only record sales see only their own.",
      input_schema: {
        type: "object",
        properties: {
          day: { type: "string", description: "A day, YYYY-MM-DD, or empty for any day." },
          limit: { type: "integer", minimum: 1, maximum: LIMITS.toolRows },
        },
        required: ["day", "limit"],
        additionalProperties: false,
      },
    },
    input: z.object({ day: z.union([isoDay, z.literal("")]), limit: z.number().int().min(1).max(LIMITS.toolRows) }).strict(),
    permissions: SEE_SALES,
    async run({ day, limit }, { db }) {
      const page = await listSales(db, { day: day || undefined, status: "completed" }, 1, limit);
      return {
        result: {
          total: page.total,
          sales: page.items.map((s) => ({
            saleId: s.id,
            soldAt: s.soldAt,
            total: s.total,
            items: s.items.map((i) => ({ product: i.productName, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal })),
          })),
        },
      };
    },
  } satisfies Tool<{ day: string; limit: number }>,

  propose_sale: {
    definition: {
      name: "propose_sale",
      description: `Propose recording a sale at the products' usual prices. Nothing is saved: the person sees the sale with Confirm and Cancel. Get product ids from search_products first. Up to ${LIMITS.saleLines} lines, up to ${LIMITS.quantityPerLine} of each.`,
      input_schema: {
        type: "object",
        properties: {
          items: {
            type: "array",
            minItems: 1,
            maxItems: LIMITS.saleLines,
            items: {
              type: "object",
              properties: {
                productId: { type: "string" },
                quantity: { type: "number", exclusiveMinimum: 0, maximum: LIMITS.quantityPerLine },
              },
              required: ["productId", "quantity"],
              additionalProperties: false,
            },
          },
        },
        required: ["items"],
        additionalProperties: false,
      },
    },
    input: z
      .object({
        items: z
          .array(z.object({ productId: z.uuid(), quantity: z.number().positive().max(LIMITS.quantityPerLine).multipleOf(0.001) }).strict())
          .min(1)
          .max(LIMITS.saleLines),
      })
      .strict(),
    permissions: ["sales.create"],
    async run({ items }, ctx) {
      const ids = new Set(items.map((i) => i.productId));
      if (ids.size !== items.length) throw new HttpError(400, "Each product once: add up the quantities.", "duplicate_product");
      const lines = [];
      for (const item of items) {
        const product = await getProduct(ctx.db, item.productId); // 404 if it isn't this shop's
        lines.push({ productId: product.id, name: product.name, unit: product.unit, quantity: item.quantity, unitPrice: product.unitPrice, lineTotal: Math.round(item.quantity * product.unitPrice * 100) / 100 });
      }
      const total = Math.round(lines.reduce((sum, l) => sum + l.lineTotal, 0) * 100) / 100;
      return propose(ctx, "record_sale", { items: items.map(({ productId, quantity }) => ({ productId, quantity })) }, { lines, total, currency: ctx.context.organization.currency });
    },
  } satisfies Tool<{ items: { productId: string; quantity: number }[] }>,

  propose_product: {
    definition: {
      name: "propose_product",
      description:
        "Propose adding a new product, with no stock (stock is added on the Stock page). Nothing is saved: the person sees it with Confirm and Cancel. Use a category id from list_categories, or a new category name, or neither.",
      input_schema: {
        type: "object",
        properties: {
          name: { type: "string", maxLength: 200 },
          price: { type: "number", minimum: 0, description: "Selling price of one unit, in the shop's currency." },
          unit: { type: "string", enum: [...UNITS] },
          barcode: { type: "string", description: "Empty if none." },
          categoryId: { type: "string", description: "An existing category's id, or empty." },
          newCategoryName: { type: "string", description: "A category to create with it, or empty." },
        },
        required: ["name", "price", "unit", "barcode", "categoryId", "newCategoryName"],
        additionalProperties: false,
      },
    },
    input: z
      .object({
        name: z.string().trim().min(1).max(200),
        price: z.number().min(0).max(LIMITS.productPrice).multipleOf(0.01),
        unit: z.enum(UNITS),
        barcode: z.string().trim().max(64),
        categoryId: z.union([z.uuid(), z.literal("")]),
        newCategoryName: z.string().trim().max(60),
      })
      .strict(),
    permissions: ["products.edit"],
    async run(input, ctx) {
      if (input.categoryId && input.newCategoryName) throw new HttpError(400, "Choose a category id or a new name, not both.", "category_conflict");
      let categoryName: string | null = input.newCategoryName || null;
      if (input.categoryId) {
        const category = (await listCategories(ctx.db)).find((c) => c.id === input.categoryId);
        if (!category) throw new HttpError(400, "That category doesn't exist.", "category_not_found");
        categoryName = category.name;
      }
      const payload = { name: input.name, price: input.price, unit: input.unit, barcode: input.barcode || null, categoryId: input.categoryId || null, newCategoryName: input.newCategoryName || null };
      return propose(ctx, "create_product", payload, { name: input.name, price: input.price, currency: ctx.context.organization.currency, unit: input.unit, barcode: payload.barcode, category: categoryName, newCategory: Boolean(input.newCategoryName) });
    },
  } satisfies Tool<{ name: string; price: number; unit: (typeof UNITS)[number]; barcode: string; categoryId: string; newCategoryName: string }>,

  propose_category: {
    definition: {
      name: "propose_category",
      description: "Propose adding a product category. Nothing is saved: the person sees it with Confirm and Cancel.",
      input_schema: {
        type: "object",
        properties: { name: { type: "string", maxLength: 60 } },
        required: ["name"],
        additionalProperties: false,
      },
    },
    input: z.object({ name: z.string().trim().min(1).max(60) }).strict(),
    permissions: ["products.edit"],
    async run({ name }, ctx) {
      return propose(ctx, "create_category", { name }, { name });
    },
  } satisfies Tool<{ name: string }>,
};

type ToolName = keyof typeof tools;
type AnyTool = Tool<unknown>;

function lookup(name: string): AnyTool | null {
  return Object.hasOwn(tools, name) ? (tools[name as ToolName] as unknown as AnyTool) : null;
}

const allowed = (tool: AnyTool, context: RequestContext) => tool.permissions.some((p) => context.permissions.includes(p));

/** The tools this person may use: the model isn't even told about the others. */
export function toolsFor(context: RequestContext): ToolDefinition[] {
  return Object.values(tools)
    .filter((tool) => allowed(tool as unknown as AnyTool, context))
    .map((tool) => tool.definition as ToolDefinition);
}

/**
 * Runs one tool call from the model. Never throws: a refusal or failure becomes an error
 * result the model reads (and the log records), so it can tell the person.
 */
export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome & { isError: boolean }> {
  const tool = lookup(name);
  if (!tool) return { isError: true, result: { error: "There is no such tool." } };
  if (!allowed(tool, ctx.context)) return { isError: true, result: { error: "This person doesn't have permission for that." } };
  const parsed = tool.input.safeParse(rawInput);
  if (!parsed.success) {
    return { isError: true, result: { error: "Invalid input.", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) } };
  }
  try {
    return { isError: false, ...(await tool.run(parsed.data, ctx)) };
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "That didn't work.";
    return { isError: true, result: { error: message } };
  }
}
