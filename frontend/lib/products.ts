import type { StockLevel } from "@/lib/stock-status";

/*
 * The rules behind the Products screen: what a product is, how search and the
 * category filter pick products, and how the add/edit form is checked.
 * Pure functions with no React and no wording: the screen turns the error codes
 * below into sentences from the locale files ("products.form.errors").
 */

/** The categories a product can be in. Their names live in the locale files ("products.categories"). */
export const CATEGORY_IDS = ["coffee", "dairy", "bakery", "drinks", "snacks", "other"] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

/** What a product is counted in. Their names live in the locale files ("products.units"). */
export const UNIT_IDS = ["pcs", "packs", "boxes", "kg", "litres"] as const;
export type UnitId = (typeof UNIT_IDS)[number];

/** Units you can only have whole amounts of: 2.5 kg makes sense, 2.5 boxes doesn't. */
const WHOLE_UNITS: readonly UnitId[] = ["pcs", "packs", "boxes"];

export type Product = StockLevel & {
  id: string;
  /** What the owner calls it. Stays exactly as typed, in whatever language they typed it. */
  name: string;
  category: CategoryId;
  unit: UnitId;
  /** What one unit cost the shop, in dollars. */
  unitCost: number;
  /** What one unit sells for, in dollars. */
  unitPrice: number;
};

function isCategoryId(value: string): value is CategoryId {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}

function isUnitId(value: string): value is UnitId {
  return (UNIT_IDS as readonly string[]).includes(value);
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

/** The category filter's "All categories" option. */
export const ALL_CATEGORIES = "all";
export type CategoryFilter = CategoryId | typeof ALL_CATEGORIES;

/** The products whose name contains the search text and that are in the chosen category. */
export function filterProducts(products: Product[], query: string, category: CategoryFilter) {
  const wanted = normalizeForSearch(query);
  return products.filter(
    (product) =>
      (category === ALL_CATEGORIES || product.category === category) &&
      (wanted === "" || normalizeForSearch(product.name).includes(wanted))
  );
}

/** Alphabetical by name, the way the page's language sorts (Arabic order on the Arabic page). */
export function sortByName(products: Product[], lang: string) {
  const collator = new Intl.Collator(lang, { sensitivity: "base", numeric: true });
  return [...products].sort((a, b) => collator.compare(a.name, b.name));
}

/* ---------- Reading numbers ---------- */

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits, which Arabic phone keyboards often type. */
const EASTERN_DIGITS = /[٠-٩۰-۹]/g;

/**
 * Reads a number the way a shop owner might type it, or returns null if it isn't one.
 * Accepts "12", "2.5", "2,5", "1,200", "$2.50", "١٢" and "٢٫٥" (Arabic digits and decimal mark).
 * Rejects negatives, letters and empty text.
 */
export function parseAmount(raw: string): number | null {
  let text = raw
    .trim()
    .replace(EASTERN_DIGITS, (digit) => String(digit.charCodeAt(0) & 0xf)) // ٣ and ۳ both end in 3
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

/* ---------- The add/edit form ---------- */

/** What the form fields hold, as typed. */
export type ProductFormValues = {
  name: string;
  category: string;
  unit: string;
  quantity: string;
  reorderLevel: string;
  unitCost: string;
  unitPrice: string;
};

export type ProductFormField = keyof ProductFormValues;

/** Why a field was rejected. Each maps to a sentence in "products.form.errors". */
type ProductFormError =
  | "nameRequired"
  | "nameTaken"
  | "categoryRequired"
  | "quantityRequired"
  | "reorderRequired"
  | "amountInvalid"
  | "wholeNumber"
  | "priceRequired"
  | "priceInvalid"
  | "tooBig";

export type ProductFormErrors = Partial<Record<ProductFormField, ProductFormError>>;

/** Anything bigger is almost certainly a typing mistake. */
const MAX_AMOUNT = 1_000_000_000;

/** The order fields appear in, so the first error found is the first one on screen. */
export const FORM_FIELD_ORDER: ProductFormField[] = [
  "name",
  "category",
  "quantity",
  "unit",
  "reorderLevel",
  "unitCost",
  "unitPrice",
];

/**
 * Checks the add/edit form. Returns the errors by field, or the finished product
 * details when everything is right.
 *
 * `otherNames` are the names of the shop's other products, so two products can't
 * share a name (it would make search and the delete confirmation ambiguous).
 */
export function validateProductForm(
  values: ProductFormValues,
  otherNames: string[]
): { errors: ProductFormErrors } | { errors: null; product: Omit<Product, "id"> } {
  const errors: ProductFormErrors = {};

  const name = values.name.trim().replace(/\s+/g, " ");
  if (!name) errors.name = "nameRequired";
  else if (otherNames.some((other) => normalizeForSearch(other) === normalizeForSearch(name))) errors.name = "nameTaken";

  if (!isCategoryId(values.category)) errors.category = "categoryRequired";

  // The unit always has a value (it's a list with a default), but check anyway.
  const unit: UnitId = isUnitId(values.unit) ? values.unit : "pcs";
  const mustBeWhole = WHOLE_UNITS.includes(unit);

  const checkAmount = (field: "quantity" | "reorderLevel", requiredError: ProductFormError) => {
    if (!values[field].trim()) return void (errors[field] = requiredError);
    const amount = parseAmount(values[field]);
    if (amount === null) errors[field] = "amountInvalid";
    else if (amount >= MAX_AMOUNT) errors[field] = "tooBig";
    else if (mustBeWhole && !Number.isInteger(amount)) errors[field] = "wholeNumber";
    return amount;
  };
  const quantity = checkAmount("quantity", "quantityRequired");
  const reorderLevel = checkAmount("reorderLevel", "reorderRequired");

  const checkPrice = (field: "unitCost" | "unitPrice") => {
    if (!values[field].trim()) return void (errors[field] = "priceRequired");
    const price = parseAmount(values[field]);
    // Prices have at most two decimal places (cents).
    if (price === null || !/^\d+(\.\d{1,2})?$/.test(String(price))) errors[field] = "priceInvalid";
    else if (price >= MAX_AMOUNT) errors[field] = "tooBig";
    return price;
  };
  const unitCost = checkPrice("unitCost");
  const unitPrice = checkPrice("unitPrice");

  if (Object.keys(errors).length > 0) return { errors };

  return {
    errors: null,
    product: {
      name,
      category: values.category as CategoryId,
      unit,
      quantity: quantity as number,
      reorderLevel: reorderLevel as number,
      unitCost: unitCost as number,
      unitPrice: unitPrice as number,
    },
  };
}

/** The form's starting values: empty for a new product, the product's details when editing. */
export function formValuesFor(product?: Product): ProductFormValues {
  if (!product) {
    return { name: "", category: "", unit: "pcs", quantity: "", reorderLevel: "", unitCost: "", unitPrice: "" };
  }
  return {
    name: product.name,
    category: product.category,
    unit: product.unit,
    quantity: String(product.quantity),
    reorderLevel: String(product.reorderLevel),
    unitCost: String(product.unitCost),
    unitPrice: String(product.unitPrice),
  };
}
