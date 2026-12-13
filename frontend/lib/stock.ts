import { ALL_CATEGORIES, MAX_AMOUNT, WHOLE_UNITS, filterProducts, parseAmount, type Product } from "@/lib/products";

/*
 * Stock changes: deliveries, waste and count corrections, recorded by hand on the Stock page.
 * They follow the database's adjust_stock() (supabase/migrations): a delivery adds stock, waste
 * takes it away, a correction can go either way. Sales change stock on their own, so they're not here.
 */

/** The changes a person records. */
export const STOCK_CHANGE_KINDS = ["restock", "waste", "adjustment"] as const;
export type StockChangeKind = (typeof STOCK_CHANGE_KINDS)[number];

/** Every type in the history: also "initial", the first count when a product is added. */
export type StockChangeType = StockChangeKind | "initial";
export const STOCK_CHANGE_TYPES: StockChangeType[] = ["restock", "waste", "adjustment", "initial"];

/** The database's limit on a change's reason (stock_movement.reason). */
export const STOCK_REASON_MAX = 300;

export type StockChange = {
  id: string;
  productId: string;
  type: StockChangeType;
  /** Positive when stock came in, negative when it went out. */
  quantityDelta: number;
  reason: string | null;
  /** When it was recorded (an ISO time). */
  at: string;
};

/** A change ready to record: what POST /api/inventory/stock-adjustments takes. */
export type NewStockChange = Pick<StockChange, "productId" | "type" | "quantityDelta" | "reason">;

/** The history's filter: every type, or one. */
export const ALL_TYPES = "all";
export type StockTypeFilter = StockChangeType | typeof ALL_TYPES;

/* ---------- The "Record a change" form ---------- */

/**
 * What the form holds, as typed. For a correction, `quantity` is what's on the shelf now
 * (the change is the difference); otherwise it's how many came in or went out.
 */
export type StockFormValues = { productId: string; kind: StockChangeKind; quantity: string; reason: string };
export type StockFormField = "productId" | "quantity";
export type StockFormError =
  | "productRequired"
  | "quantityRequired"
  | "quantityInvalid"
  | "quantityZero"
  | "quantityWhole"
  | "quantityDecimals"
  | "quantityTooBig"
  | "countUnchanged";
export type StockFormErrors = Partial<Record<StockFormField, StockFormError>>;

/** How many digits a number has after the decimal point: 2.505 -> 3. */
function decimalPlaces(value: number) {
  const [, decimals = ""] = String(value).split(".");
  return /e/i.test(String(value)) ? Infinity : decimals.length;
}

/** Stock is kept to 3 decimals (numeric(12, 3)); this keeps sums like 0.1 + 0.2 tidy. */
export function roundQuantity(n: number) {
  return Math.round(n * 1000) / 1000;
}

/**
 * Checks the form against the database's rules, and works out the change: errors by field,
 * or the change to record. Whole-unit products (pieces, packs, boxes) only take whole numbers.
 */
export function validateStockChange(
  values: StockFormValues,
  products: Product[]
): { errors: StockFormErrors } | { change: NewStockChange } {
  const errors: StockFormErrors = {};
  const product = products.find((candidate) => candidate.id === values.productId);
  if (!product) errors.productId = "productRequired";

  const amount = parseAmount(values.quantity);
  if (values.quantity.trim() === "") errors.quantity = "quantityRequired";
  else if (amount === null) errors.quantity = "quantityInvalid";
  else if (amount === 0 && values.kind !== "adjustment") errors.quantity = "quantityZero";
  else if (amount >= MAX_AMOUNT) errors.quantity = "quantityTooBig";
  else if (decimalPlaces(amount) > 3) errors.quantity = "quantityDecimals";
  else if (product && WHOLE_UNITS.includes(product.unit) && !Number.isInteger(amount)) errors.quantity = "quantityWhole";

  if (!product || amount === null || errors.quantity) return { errors };

  const quantityDelta =
    values.kind === "restock" ? amount : values.kind === "waste" ? -amount : roundQuantity(amount - product.quantity);
  if (quantityDelta === 0) return { errors: { quantity: "countUnchanged" } };

  return {
    change: { productId: product.id, type: values.kind, quantityDelta, reason: values.reason.trim() || null },
  };
}

/** The history newest first, matching a product name or barcode and a type. */
export function filterStockChanges(
  changes: StockChange[],
  products: Product[],
  search: string,
  type: StockTypeFilter
) {
  // The same matching as the Products page's search box.
  const matching = new Set(filterProducts(products, search, ALL_CATEGORIES).map((product) => product.id));
  return changes
    .filter((change) => (type === ALL_TYPES || change.type === type) && matching.has(change.productId))
    .sort((a, b) => b.at.localeCompare(a.at));
}
