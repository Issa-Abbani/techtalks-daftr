import type { SupabaseClient } from "@supabase/supabase-js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";
import { escapeLike, normalizeForSearch } from "../lib/search.js";
import { defaultLocationId } from "./locations.services.js";

// Sales are read from the sale_overview view and written only through the
// database functions record_sale(), edit_sale() and void_sale(), which keep
// stock and totals right. A sale is never deleted: cancelling ("voiding") it
// keeps it for the record and puts its products back in stock. Editing voids it
// and records a corrected copy that points back at it.
//
// Everything runs as the signed-in user, so the database decides what they see:
// a cashier only gets their own sales.

export type SaleStatus = "completed" | "void";

/** One line of a sale as sent by the app. unitPrice defaults to the product's sell price. */
export interface SaleItemInput {
  productId: string;
  quantity: number;
  unitPrice?: number | undefined;
}

export interface SaleFilter {
  /** Matches sales that include a product whose name contains this text. */
  search?: string | undefined;
  /** A Lebanese calendar day, "YYYY-MM-DD". */
  day?: string | undefined;
  status?: SaleStatus | undefined;
}

/** A sale as the API returns it (built by the sale_overview view). */
export interface Sale {
  id: string;
  status: SaleStatus;
  soldAt: string;
  total: number;
  items: {
    id: string;
    productId: string;
    productName: string | null;
    unit: string | null;
    quantity: number;
    unitPrice: number;
    /** What one unit cost the shop when sold. Only the owner sees it; null for everyone else. */
    unitCost: number | null;
    lineTotal: number;
  }[];
  location: { id: string; name: string | null };
  soldBy: { id: string; email: string | null } | null;
  voidedAt: string | null;
  voidedBy: { id: string; email: string | null } | null;
  voidReason: string | null;
  replacesSaleId: string | null;
  replacedBySaleId: string | null;
  createdAt: string;
}

const saleNotFound = () => new HttpError(404, "That sale does not exist.", "sale_not_found");

/** Database errors from a write. A product or location named in the request body is bad input, not a missing page. */
function writeError(error: Parameters<typeof fromPostgrestError>[0]) {
  const httpError = fromPostgrestError(error);
  if (httpError.code === "product_not_found" || httpError.code === "location_not_found") httpError.status = 400;
  return httpError;
}

const toRpcItems = (items: SaleItemInput[]) =>
  items.map((item) => ({ product_id: item.productId, quantity: item.quantity, unit_price: item.unitPrice ?? null }));

/** sale_overview filtered by `filter`. Pass the columns to select and any select options. */
function overview(db: SupabaseClient, filter: SaleFilter, columns: string, options?: { count: "exact"; head?: boolean }) {
  let query = db.from("sale_overview").select(columns, options);
  if (filter.day) query = query.eq("sold_on", filter.day);
  if (filter.status) query = query.eq("status", filter.status);
  const search = normalizeForSearch(filter.search ?? "");
  if (search) query = query.like("search_text", `%${escapeLike(search)}%`);
  return query;
}

/** One page of sales, newest first. A page past the end comes back as the last page. */
export async function listSales(db: SupabaseClient, filter: SaleFilter, page: number, pageSize: number) {
  const { count, error: countError } = await overview(db, filter, "id", { count: "exact", head: true });
  if (countError) throw fromPostgrestError(countError);

  const total = count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const from = (currentPage - 1) * pageSize;

  const { data, error } = await overview(db, filter, "details")
    .order("sold_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw fromPostgrestError(error);

  const items = (data as unknown as { details: Sale }[]).map((row) => row.details);
  return { items, total, page: currentPage, pageCount };
}

export async function getSale(db: SupabaseClient, saleId: string): Promise<Sale> {
  const { data, error } = await db.from("sale_overview").select("details").eq("id", saleId).maybeSingle();
  if (error) throw fromPostgrestError(error);
  if (!data) throw saleNotFound();
  return (data as unknown as { details: Sale }).details;
}

/** The days that have sales, newest first ("YYYY-MM-DD"). */
export async function listSaleDays(db: SupabaseClient, status?: SaleStatus) {
  const { data, error } = await db.rpc("sale_days", { p_status: status ?? null });
  if (error) throw fromPostgrestError(error);
  return data as string[];
}

/**
 * The page a sale is on for this filter, or null if the filter leaves it out.
 * Lets the app jump to a sale it just recorded or edited.
 */
export async function pageOfSale(db: SupabaseClient, saleId: string, filter: SaleFilter, pageSize: number) {
  const { data: sale, error } = await overview(db, filter, "id, sold_at").eq("id", saleId).maybeSingle();
  if (error) throw fromPostgrestError(error);
  if (!sale) return null;

  // Sales are listed by sold_at, then id, both newest first: count the ones before this one.
  const { sold_at: soldAt } = sale as unknown as { sold_at: string };
  const { count, error: countError } = await overview(db, filter, "id", { count: "exact", head: true }).or(
    `sold_at.gt."${soldAt}",and(sold_at.eq."${soldAt}",id.gt.${saleId})`
  );
  if (countError) throw fromPostgrestError(countError);
  return Math.floor((count ?? 0) / pageSize) + 1;
}

export async function recordSale(
  db: SupabaseClient,
  input: { items: SaleItemInput[]; soldAt?: string | undefined; locationId?: string | undefined }
) {
  // A business with several locations must say which one the sale was made at.
  const locationId = input.locationId ?? (await defaultLocationId(db));
  const { data, error } = await db.rpc("record_sale", {
    p_location_id: locationId,
    p_items: toRpcItems(input.items),
    p_sold_at: input.soldAt ?? null,
  });
  if (error) throw writeError(error);
  return getSale(db, data as string);
}

/** Replaces a sale's items (and optionally its time). Returns the corrected sale, which has a new id. */
export async function editSale(
  db: SupabaseClient,
  saleId: string,
  input: { items: SaleItemInput[]; soldAt?: string | undefined; reason?: string | undefined }
) {
  const { data, error } = await db.rpc("edit_sale", {
    p_sale_id: saleId,
    p_items: toRpcItems(input.items),
    p_sold_at: input.soldAt ?? null,
    p_reason: input.reason ?? null,
  });
  if (error) throw writeError(error);
  return getSale(db, data as string);
}

/** Cancels a sale and puts its products back in stock. Returns the cancelled sale. */
export async function voidSale(db: SupabaseClient, saleId: string, reason?: string) {
  const { error } = await db.rpc("void_sale", { p_sale_id: saleId, p_reason: reason ?? null });
  if (error) throw writeError(error);
  return getSale(db, saleId);
}
