import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";
import { escapeLike, normalizeForSearch } from "../lib/search.js";
import { defaultLocationId } from "./locations.services.js";

// Products and their stock, in the shapes frontend/lib/products-api.ts expects.
//
// Products are read from the product_overview view and written through the
// database function save_product(), which saves the product, a new category if
// the form named one, and the shelf quantity in one transaction. Stock changes
// go through adjust_stock(). Deleting a product archives it: sales still point
// at it.
//
// Cost prices are the owner's alone: the database gives unitCost to the owner
// and null to everyone else, and refuses a cost from anyone else.

export const UNITS = ["pcs", "packs", "boxes", "kg", "litres"] as const;
export type Unit = (typeof UNITS)[number];

/** A product as the API returns it. Matches Product in frontend/lib/products.ts. */
export interface Product {
  id: string;
  name: string;
  /** The barcode or the shop's own product code, or null. */
  sku: string | null;
  categoryId: string | null;
  unit: string;
  /** On the shelf, all locations together. */
  quantity: number;
  reorderLevel: number | null;
  /** What one unit costs the shop. Only the owner sees it; null for everyone else. */
  unitCost: number | null;
  /** What one unit sells for. */
  unitPrice: number;
  /** The last day it can be sold, "YYYY-MM-DD", or null. */
  expiresOn: string | null;
}

export interface Category {
  id: string;
  name: string;
}

export interface ProductFilter {
  /** Matches the name or the barcode, ignoring case, accents and Arabic hamza. */
  search?: string | undefined;
  categoryId?: string | undefined;
}

/** What the product form sends. Matches ProductDetails in frontend/lib/products.ts. */
export interface ProductInput {
  name: string;
  sku: string | null;
  /** An existing category, or the name of one to use or create. */
  category: { id: string } | { newName: string };
  unit: Unit;
  /** The amount on the shelf. Leave out to keep stock as it is. */
  quantity?: number | undefined;
  reorderLevel: number | null;
  /** Owner only. Leave out to keep the current cost (0 for a new product). */
  unitCost?: number | undefined;
  unitPrice: number;
  expiresOn: string | null;
  /** Which location `quantity` is for. Needed only when the business has several. */
  locationId?: string | undefined;
}

export type StockChangeType = "initial" | "restock" | "adjustment" | "waste";

const COLUMNS = "id, name, sku, category_id, unit, quantity, reorder_level, unit_cost, sell_price, expires_at";

interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  category_id: string | null;
  unit: string;
  quantity: number;
  reorder_level: number | null;
  unit_cost: number | null;
  sell_price: number;
  expires_at: string | null;
}

const toProduct = (row: ProductRow): Product => ({
  id: row.id,
  name: row.name,
  sku: row.sku,
  categoryId: row.category_id,
  unit: row.unit,
  quantity: Number(row.quantity),
  reorderLevel: row.reorder_level === null ? null : Number(row.reorder_level),
  unitCost: row.unit_cost === null ? null : Number(row.unit_cost),
  unitPrice: Number(row.sell_price),
  expiresOn: row.expires_at,
});

const productNotFound = () => new HttpError(404, "That product does not exist.", "product_not_found");

/**
 * Database errors from a write. A taken name or barcode is a 409 with its own
 * code; a category, product or location named in the request body is bad input.
 */
function writeError(error: PostgrestError, { productInBody }: { productInBody: boolean }) {
  if (error.code === "23505" && (error.hint === "name_taken" || error.hint === "sku_taken")) {
    return new HttpError(409, error.message, error.hint);
  }
  const httpError = fromPostgrestError(error);
  const inBody = ["category_not_found", "location_not_found", ...(productInBody ? ["product_not_found"] : [])];
  if (httpError.code && inBody.includes(httpError.code)) httpError.status = 400;
  return httpError;
}

/** product_overview filtered by `filter`. */
function overview(db: SupabaseClient, filter: ProductFilter, columns: string, options?: { count: "exact"; head?: boolean }) {
  let query = db.from("product_overview").select(columns, options);
  if (filter.categoryId) query = query.eq("category_id", filter.categoryId);
  const search = normalizeForSearch(filter.search ?? "");
  if (search) query = query.like("search_text", `%${escapeLike(search)}%`);
  return query;
}

/** One page of products, by name. A page past the end comes back as the last page. */
export async function listProducts(db: SupabaseClient, filter: ProductFilter, page: number, pageSize: number) {
  const { count, error: countError } = await overview(db, filter, "id", { count: "exact", head: true });
  if (countError) throw fromPostgrestError(countError);

  const total = count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const from = (currentPage - 1) * pageSize;

  const { data, error } = await overview(db, filter, COLUMNS)
    .order("sort_key")
    .order("id")
    .range(from, from + pageSize - 1);
  if (error) throw fromPostgrestError(error);

  return { items: (data as unknown as ProductRow[]).map(toProduct), total, page: currentPage, pageCount };
}

export async function getProduct(db: SupabaseClient, productId: string): Promise<Product> {
  const { data, error } = await db.from("product_overview").select(COLUMNS).eq("id", productId).maybeSingle();
  if (error) throw fromPostgrestError(error);
  if (!data) throw productNotFound();
  return toProduct(data as unknown as ProductRow);
}

/** The page a product is on for this filter, or null if the filter leaves it out. */
export async function pageOfProduct(db: SupabaseClient, productId: string, filter: ProductFilter, pageSize: number) {
  const { data, error } = await db.rpc("product_page_of", {
    p_product_id: productId,
    p_search: filter.search ?? null,
    p_category_id: filter.categoryId ?? null,
    p_page_size: pageSize,
  });
  if (error) throw fromPostgrestError(error);
  return (data as number | null) ?? null;
}

/**
 * Adds a product (productId null) or replaces one. Returns the saved product,
 * and the category if this save created it.
 */
export async function saveProduct(db: SupabaseClient, productId: string | null, input: ProductInput) {
  const { data, error } = await db.rpc("save_product", {
    p_product_id: productId,
    p_name: input.name,
    p_sku: input.sku,
    p_category_id: "id" in input.category ? input.category.id : null,
    p_new_category_name: "newName" in input.category ? input.category.newName : null,
    p_unit: input.unit,
    p_reorder_level: input.reorderLevel,
    p_sell_price: input.unitPrice,
    p_cost_price: input.unitCost ?? null,
    p_quantity: input.quantity ?? null,
    p_expires_at: input.expiresOn,
    p_location_id: input.locationId ?? null,
  });
  if (error) throw writeError(error, { productInBody: false });

  const result = data as { productId: string; newCategory: Category | null };
  return { product: await getProduct(db, result.productId), newCategory: result.newCategory };
}

/** Archives a product: it leaves the list, but its sales keep pointing at it. */
export async function archiveProduct(db: SupabaseClient, productId: string) {
  const { data, error } = await db
    .from("product")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", productId)
    .is("archived_at", null)
    .select("id");
  if (error) throw fromPostgrestError(error);
  if (data.length === 0) throw productNotFound();
}

/** Records stock coming in, going out or corrected. Returns the product with its new quantity. */
export async function adjustStock(
  db: SupabaseClient,
  input: { productId: string; locationId?: string | undefined; type: StockChangeType; quantityDelta: number; reason?: string | undefined }
) {
  const locationId = input.locationId ?? (await defaultLocationId(db));
  const { error } = await db.rpc("adjust_stock", {
    p_location_id: locationId,
    p_product_id: input.productId,
    p_type: input.type,
    p_quantity_delta: input.quantityDelta,
    p_reason: input.reason ?? null,
  });
  if (error) throw writeError(error, { productInBody: true });
  return getProduct(db, input.productId);
}

/** One of the shop's own barcodes, never handed out before, for a product that has none. */
export async function newBarcode(db: SupabaseClient) {
  const { data, error } = await db.rpc("next_barcode");
  if (error) throw fromPostgrestError(error);
  return data as string;
}

/** The business's categories, by name. */
export async function listCategories(db: SupabaseClient): Promise<Category[]> {
  const { data, error } = await db.from("category").select("id, name");
  if (error) throw fromPostgrestError(error);
  const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  return data.sort((a, b) => collator.compare(a.name, b.name));
}
