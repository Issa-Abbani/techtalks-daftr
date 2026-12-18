import { stockStatus, type StockStatus } from "@/lib/stock-status";

/*
 * The rules behind the Products screen: what a product and a category are, how search and
 * the category filter pick products, and how the add/edit form is checked.
 * Pure functions with no React and no wording: the screen turns the error codes below into
 * sentences from the locale files ("products.form.errors").
 *
 * Everything here mirrors the database (supabase/migrations/..._tables.sql), so the real
 * products API can be dropped in without the rules changing:
 *   product.name           text, 1-200 characters, unique per shop ignoring case and spacing
 *   product.sku            text or null, 1-64 characters, unique per shop (exact)
 *   product.category_id    one of the shop's categories, or null once its category is deleted
 *                          (on delete set null). The form always asks for one, picked from a list:
 *                          categories are made on the Categories page.
 *   product.unit           text, 1-20 characters, default 'pcs'
 *   product.reorder_level  numeric(12,3) >= 0, or null for "no reorder level"
 *   product.cost_price     numeric(14,2) >= 0
 *   product.sell_price     numeric(14,2) >= 0
 *   product.expires_at     date or null
 *   product_stock.quantity_on_hand  numeric(12,3), per location
 *   category.name          text, 1-60 characters, unique per shop ignoring case and spacing
 */

/** What a product is counted in. Their names live in the locale files ("products.units"). */
export const UNIT_IDS = ["pcs", "packs", "boxes", "kg", "litres"] as const;
export type UnitId = (typeof UNIT_IDS)[number];

/** Units you can only have whole amounts of: 2.5 kg makes sense, 2.5 boxes doesn't. */
export const WHOLE_UNITS: readonly UnitId[] = ["pcs", "packs", "boxes"];

/** Longest values the database accepts. */
export const PRODUCT_NAME_MAX = 200;
export const SKU_MAX = 64;
export const CATEGORY_NAME_MAX = 60;

/** numeric(12,3): stock and reorder levels stay below a billion, with at most 3 decimals. */
export const MAX_AMOUNT = 1_000_000_000;
const AMOUNT_DECIMALS = 3;
/** numeric(14,2): prices stay below a trillion, with at most 2 decimals (cents). */
const MAX_PRICE = 1_000_000_000_000;
const PRICE_DECIMALS = 2;

/** One of the shop's own categories, like "Drinks". Owners make them on the Categories page. */
export type Category = {
  id: string;
  name: string;
};

export type Product = {
  id: string;
  /** What the owner calls it. Stays exactly as typed, in whatever language they typed it. */
  name: string;
  /** The barcode or the shop's own product code, or null if it has none. */
  sku: string | null;
  /** Null when its category was deleted: the product stays, without a category. */
  categoryId: string | null;
  unit: UnitId;
  /** How much is on the shelf (at the shop's location). */
  quantity: number;
  /** At or below this the product shows Low stock; null means the owner hasn't set one. */
  reorderLevel: number | null;
  /** What one unit cost the shop, in dollars. Only the owner sees it: null for everyone else. */
  unitCost: number | null;
  /** What one unit sells for, in dollars. */
  unitPrice: number;
  /** The last day it can be sold, as "YYYY-MM-DD" (the database's date type), or null. */
  expiresOn: string | null;
};

function isUnitId(value: string): value is UnitId {
  return (UNIT_IDS as readonly string[]).includes(value);
}

/** When the product stops being sellable: the end of its expiry day, or undefined without one. */
export function expiresAtOf(product: Pick<Product, "expiresOn">) {
  return product.expiresOn ? new Date(`${product.expiresOn}T23:59:59.999`) : undefined;
}

/**
 * The product's stock status (Ledger StatusBadge): Expired, Out of stock, Low stock or Healthy.
 * `today` is "YYYY-MM-DD". A product with no reorder level is never "Low stock", only
 * "Out of stock" at 0 (Ledger's handoff, "No reorder level set").
 */
export function productStatus(product: Product, today: string): StockStatus {
  return stockStatus(
    {
      quantity: product.quantity,
      // With no reorder level, 0 means only "Out of stock" applies (it's checked before Low stock).
      reorderLevel: product.reorderLevel ?? 0,
      expiresAt: expiresAtOf(product),
    },
    // Midday today, so the comparison is about days, not hours.
    new Date(`${today}T12:00:00`)
  );
}

/** Today's date as "YYYY-MM-DD" in the shop owner's own time zone. */
export function todayIso(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** A product whose expiry date is this close (in days) gets a warning. */
const EXPIRES_SOON_DAYS = 7;

/** Whole days from `today` to `date`, both "YYYY-MM-DD". */
export function daysUntil(today: string, date: string) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** True within a week of the product's expiry date (or past it). */
export function expiresSoon(product: Product, today: string) {
  return product.expiresOn !== null && daysUntil(today, product.expiresOn) <= EXPIRES_SOON_DAYS;
}

/** Low, out of stock, expired or about to expire: the products the navbar's number counts. */
export function needsAttention(product: Product, today: string) {
  return productStatus(product, today) !== "healthy" || expiresSoon(product, today);
}

/* ---------- Search and filter ---------- */

/**
 * Makes text comparable for search: lower case, accents and Arabic vowel marks
 * removed, the different forms of alef treated as one, and spaces tidied.
 * So "Croissant" finds "croissant", and "اسبريسو" finds "إسبريسو".
 */
export function normalizeForSearch(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "") // accents, and Arabic short vowels (harakat)
    .replace(/ـ/g, "") // Arabic tatweel (the stretching line)
    .replace(/[أإآ]/g, "ا")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * How the database decides two product names are the same (product.name_normalized):
 * trimmed, runs of spaces made one, lower case. Accents still count, unlike search.
 */
export function normalizeName(name: string) {
  return tidy(name).toLowerCase();
}

/** The category filter's "All categories" option. */
export const ALL_CATEGORIES = "all";
/** The category filter's "No category" option: products whose category was deleted. */
export const NO_CATEGORY = "none";
/** A category id, "all" or "none". */
export type CategoryFilter = string;

function inCategory(product: Product, filter: CategoryFilter) {
  if (filter === ALL_CATEGORIES) return true;
  if (filter === NO_CATEGORY) return product.categoryId === null;
  return product.categoryId === filter;
}

/**
 * The products in the chosen category whose name contains the search text, or whose
 * barcode does (so scanning a barcode into the search box finds its product).
 */
export function filterProducts(products: Product[], query: string, categoryFilter: CategoryFilter) {
  const wanted = normalizeForSearch(query);
  return products.filter(
    (product) =>
      inCategory(product, categoryFilter) &&
      (wanted === "" ||
        normalizeForSearch(product.name).includes(wanted) ||
        (product.sku !== null && normalizeForSearch(product.sku).includes(wanted)))
  );
}

/** Alphabetical by name, the way the page's language sorts (Arabic order on the Arabic page). */
export function sortByName<T extends { name: string }>(items: T[], lang: string) {
  const collator = new Intl.Collator(lang, { sensitivity: "base", numeric: true });
  return [...items].sort((a, b) => collator.compare(a.name, b.name));
}

/** The existing category with this name, ignoring case, accents and extra spaces, if there is one. */
export function findCategory(categories: Category[], name: string) {
  const wanted = normalizeForSearch(name);
  return categories.find((category) => normalizeForSearch(category.name) === wanted);
}

/** Why a category name was rejected. Each maps to a sentence in "products.categories.errors". */
export type CategoryNameError = "required" | "tooLong" | "taken";

/**
 * Checks a category name typed in the Categories modal. Returns the tidied name, or why it
 * can't be used. "taken" also gives the category that already has it, so the screen can name it.
 * A name counts as taken when it matches another category ignoring case, accents and spacing,
 * a little stricter than the database (case and spacing), so near twins like "Dairy" and
 * "dairy " never both exist. `exceptId` is the category being renamed: it may keep its own name.
 */
export function validateCategoryName(
  value: string,
  categories: Category[],
  exceptId?: string
): { name: string } | { error: CategoryNameError; existing?: Category } {
  const name = tidy(value);
  if (!name) return { error: "required" };
  if (name.length > CATEGORY_NAME_MAX) return { error: "tooLong" };
  const existing = findCategory(
    categories.filter((category) => category.id !== exceptId),
    name
  );
  return existing ? { error: "taken", existing } : { name };
}

/* ---------- Reading numbers ---------- */

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits, which Arabic phone keyboards often type. */
const EASTERN_DIGITS = /[٠-٩۰-۹]/g;

/** Turns Arabic-Indic and Persian digits into 0-9, so codes and numbers read the same however they're typed. */
export function westernDigits(text: string) {
  return text.replace(EASTERN_DIGITS, (digit) => String(digit.charCodeAt(0) & 0xf)); // ٣ and ۳ both end in 3
}

/**
 * Reads a number the way a shop owner might type it, or returns null if it isn't one.
 * Accepts "12", "2.5", "2,5", "1,200", "$2.50", "١٢" and "٢٫٥" (Arabic digits and decimal mark).
 * Rejects negatives, letters and empty text.
 */
export function parseAmount(raw: string): number | null {
  let text = westernDigits(raw.trim())
    .replace(/٫/g, ".") // Arabic decimal separator
    .replace(/٬/g, ",") // Arabic thousands separator
    .replace(/^\$\s*/, "")
    .replace(/\s+/g, "");

  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) {
    text = text.replace(/,/g, ""); // "1,200" or "1,200.50": commas group thousands
  } else if (/^\d+,\d+$/.test(text)) {
    text = text.replace(",", "."); // "2,5": a comma used as the decimal mark
  }

  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

/** How many digits a number has after the decimal point: 2.505 -> 3. */
function decimalPlaces(value: number) {
  const [, decimals = ""] = String(value).split(".");
  return /e/i.test(String(value)) ? Infinity : decimals.length;
}

/** A price changed by a percentage (10 for 10% dearer, -10 for 10% cheaper), rounded to the cent. */
export function repriced(price: number, percent: number) {
  return Math.round(price * (100 + percent)) / 100;
}

/**
 * A price for something that costs `unitCost`, at the shop's usual margin: the middle markup of the
 * products in its category (or of all of them, when the category has fewer than 3 to go by),
 * rounded to the nearest $0.25 ($0.05 under $1). Null when there's nothing to go by.
 */
export function suggestedPrice(products: Product[], categoryId: string, unitCost: number) {
  // Products with a known cost: staff who may not see costs get no suggestion.
  const priced = products.flatMap(({ unitCost: cost, unitPrice, categoryId: id }) =>
    cost && unitPrice > 0 ? [{ categoryId: id, markup: unitPrice / cost }] : []
  );
  const sameCategory = priced.filter((product) => product.categoryId === categoryId);
  const markups = (sameCategory.length >= 3 ? sameCategory : priced)
    .map((product) => product.markup)
    .sort((a, b) => a - b);
  if (markups.length < 3 || unitCost <= 0) return null;
  const price = unitCost * markups[Math.floor(markups.length / 2)];
  const steps = price < 1 ? 20 : 4; // per dollar
  return Math.round(price * steps) / steps || null;
}

/* ---------- The add/edit form ---------- */

/** What the form fields hold, as typed. The category is the id picked from the list ("" for none yet). */
export type ProductFormValues = {
  name: string;
  sku: string;
  category: string;
  unit: string;
  quantity: string;
  reorderLevel: string;
  expiresOn: string;
  unitCost: string;
  unitPrice: string;
};

export type ProductFormField = keyof ProductFormValues;

/** Why a field was rejected. Each maps to a sentence in "products.form.errors". */
type ProductFormError =
  | "nameRequired"
  | "nameTaken"
  | "nameTooLong"
  | "skuTooLong"
  | "skuTaken"
  | "categoryRequired"
  | "categoryGone"
  | "quantityRequired"
  | "amountInvalid"
  | "wholeNumber"
  | "tooManyDecimals"
  | "dateInvalid"
  | "priceRequired"
  | "priceInvalid"
  | "tooBig";

export type ProductFormErrors = Partial<Record<ProductFormField, ProductFormError>>;

/** A checked product, ready to save: always in one of the shop's categories. */
export type ProductDetails = Omit<Product, "id" | "categoryId"> & { categoryId: string };

/** The order fields appear in, so the first error found is the first one on screen. */
export const FORM_FIELD_ORDER: ProductFormField[] = [
  "name",
  "sku",
  "category",
  "quantity",
  "unit",
  "reorderLevel",
  "expiresOn",
  "unitCost",
  "unitPrice",
];

/** Trims and turns runs of spaces into one: "  Oat   milk " -> "Oat milk". */
const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

/** True for a real calendar date written "YYYY-MM-DD" (what a date field gives). */
function isIsoDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/**
 * Checks the add/edit form. Returns the errors by field, or the finished product details.
 *
 * - `otherNames`: names of the shop's other products the screen knows about. The products API
 *   checks against all of them too (the screen only holds one page).
 * - `categories`: the shop's categories. The picked one must still be one of them.
 * - `withCost`: false when the form has no cost field (only the owner sees costs). The details
 *   then carry a null cost, which the API leaves as it is.
 */
export function validateProductForm(
  values: ProductFormValues,
  { otherNames, categories, withCost = true }: { otherNames: string[]; categories: Category[]; withCost?: boolean }
): { errors: ProductFormErrors } | { errors: null; product: ProductDetails } {
  const errors: ProductFormErrors = {};

  const name = tidy(values.name);
  if (!name) errors.name = "nameRequired";
  else if (name.length > PRODUCT_NAME_MAX) errors.name = "nameTooLong";
  else if (otherNames.some((other) => normalizeName(other) === normalizeName(name))) errors.name = "nameTaken";

  // Barcodes are codes, not words: spaces are dropped and Arabic digits read as 0-9.
  const sku = westernDigits(values.sku).replace(/\s+/g, "");
  if (sku.length > SKU_MAX) errors.sku = "skuTooLong";

  const categoryId = values.category;
  if (!categoryId) errors.category = "categoryRequired";
  else if (!categories.some((category) => category.id === categoryId)) errors.category = "categoryGone";

  // The unit always has a value (it's a list with a default), but check anyway.
  const unit: UnitId = isUnitId(values.unit) ? values.unit : "pcs";
  const mustBeWhole = WHOLE_UNITS.includes(unit);

  // Stock and reorder levels: numeric(12,3), so at most 3 decimals and below a billion.
  const checkAmount = (field: "quantity" | "reorderLevel") => {
    const amount = parseAmount(values[field]);
    if (amount === null) errors[field] = "amountInvalid";
    else if (amount >= MAX_AMOUNT) errors[field] = "tooBig";
    else if (mustBeWhole && !Number.isInteger(amount)) errors[field] = "wholeNumber";
    else if (decimalPlaces(amount) > AMOUNT_DECIMALS) errors[field] = "tooManyDecimals";
    return amount;
  };
  const quantity = values.quantity.trim() ? checkAmount("quantity") : void (errors.quantity = "quantityRequired");
  // The reorder level is optional: empty means "no reorder level".
  const reorderLevel = values.reorderLevel.trim() ? checkAmount("reorderLevel") : null;

  const expiresOn = values.expiresOn.trim();
  if (expiresOn && !isIsoDate(expiresOn)) errors.expiresOn = "dateInvalid";

  // Prices: numeric(14,2), so at most 2 decimals (cents) and below a trillion.
  const checkPrice = (field: "unitCost" | "unitPrice") => {
    if (!values[field].trim()) return void (errors[field] = "priceRequired");
    const price = parseAmount(values[field]);
    if (price === null || decimalPlaces(price) > PRICE_DECIMALS) errors[field] = "priceInvalid";
    else if (price >= MAX_PRICE) errors[field] = "tooBig";
    return price;
  };
  const unitCost = withCost ? checkPrice("unitCost") : null;
  const unitPrice = checkPrice("unitPrice");

  if (Object.keys(errors).length > 0) return { errors };

  return {
    errors: null,
    product: {
      name,
      sku: sku || null,
      categoryId,
      unit,
      quantity: quantity as number,
      reorderLevel,
      expiresOn: expiresOn || null,
      unitCost: unitCost as number | null,
      unitPrice: unitPrice as number,
    },
  };
}

/** The form's starting values: empty for a new product, the product's details when editing. */
export function formValuesFor(product: Product | undefined, categories: Category[]): ProductFormValues {
  if (!product) {
    return {
      name: "",
      sku: "",
      category: "",
      unit: "pcs",
      quantity: "",
      reorderLevel: "",
      expiresOn: "",
      unitCost: "",
      unitPrice: "",
    };
  }
  return {
    name: product.name,
    sku: product.sku ?? "",
    // A product whose category was deleted starts with none picked, so saving asks for one.
    category: categories.some((category) => category.id === product.categoryId) ? (product.categoryId ?? "") : "",
    unit: product.unit,
    quantity: String(product.quantity),
    reorderLevel: product.reorderLevel === null ? "" : String(product.reorderLevel),
    expiresOn: product.expiresOn ?? "",
    unitCost: product.unitCost === null ? "" : String(product.unitCost),
    unitPrice: String(product.unitPrice),
  };
}
