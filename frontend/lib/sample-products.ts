import type { Dictionary } from "@/lib/i18n";
import type { Category, Product, UnitId } from "@/lib/products";
import type { SampleShop } from "@/lib/products-api";
import { sampleProducts as dashboardProducts, type SampleProductId } from "@/lib/sample-dashboard";
import { sampleStockChanges } from "@/lib/sample-stock";

/*
 * The Products screen's starting data until the backend sends a shop's real products.
 *
 * It's the dashboard's sample shop (the same 8 products with the same stock and prices, so the
 * two screens agree) plus more products, so there are several pages to browse. Names come from
 * the locale files so they follow the page's language; once the owner edits one it's theirs.
 *
 * Barcodes are valid EAN-13 numbers, so they can be scanned. Bought-in products have codes in
 * Lebanon's GS1 range (528...). The croissant, baked in the shop, has one of the shop's own codes
 * (starting with 2, see lib/barcode.ts); the other baked goods have none yet. Perishables have an expiry date; the yogurt's has passed.
 */

type SampleCategoryId = keyof Dictionary["products"]["sampleCategories"];
type ExtraProductId = keyof Dictionary["products"]["sampleProducts"];

type Extras = {
  sku: string | null;
  /** "YYYY-MM-DD", or null. */
  expiresOn: string | null;
};

// What the dashboard doesn't need for its 8 products: category, unit, barcode and expiry date.
const dashboardDetails: Record<SampleProductId, { category: SampleCategoryId; unit: UnitId } & Extras> = {
  espresso: { category: "coffee", unit: "packs", sku: "5280000010017", expiresOn: null },
  croissant: { category: "bakery", unit: "pcs", sku: "2000000000015", expiresOn: null },
  milk: { category: "dairy", unit: "pcs", sku: "5280000010024", expiresOn: "2026-12-07" },
  water: { category: "drinks", unit: "pcs", sku: "5280000010031", expiresOn: null },
  oatMilk: { category: "dairy", unit: "pcs", sku: "5280000010048", expiresOn: "2027-02-01" },
  chocolate: { category: "snacks", unit: "pcs", sku: "5280000010055", expiresOn: null },
  juice: { category: "drinks", unit: "pcs", sku: "5280000010062", expiresOn: "2027-01-10" },
  syrup: { category: "coffee", unit: "pcs", sku: "5280000010079", expiresOn: null },
};

// [category, unit, in stock, reorder level (null: none set), cost per unit, price per unit, barcode, expiry date]
type Row = [SampleCategoryId, UnitId, number, number | null, number, number, string | null, string | null];

const extraProducts: Record<ExtraProductId, Row> = {
  greenTea: ["coffee", "boxes", 14, 5, 2.5, 4, "5280000010086", null],
  blackTea: ["coffee", "packs", 6, 4, 3, 5, "5280000010093", null],
  groundCoffee: ["coffee", "packs", 11, 6, 4, 7, "5280000010109", null],
  sugar: ["other", "packs", 20, 8, 0.9, 1.5, "5280000010116", null],
  cups: ["other", "packs", 3, 5, 2, 3, "5280000010123", null],
  napkins: ["other", "packs", 12, 4, 1, 1.75, "5280000010130", null],
  muffin: ["bakery", "pcs", 8, 6, 0.9, 2.25, null, null],
  bagel: ["bakery", "pcs", 0, 6, 0.5, 1.5, null, null],
  bread: ["bakery", "pcs", 15, 8, 0.6, 1.25, null, null],
  halloumi: ["dairy", "pcs", 7, 5, 2.2, 3.5, "5280000010147", "2027-01-15"],
  yogurt: ["dairy", "pcs", 18, 6, 0.8, 1.5, "5280000010154", "2026-12-02"],
  labneh: ["dairy", "pcs", 4, 5, 1.8, 3, "5280000010161", "2026-12-20"],
  butter: ["dairy", "pcs", 9, 4, 1.6, 2.5, "5280000010178", "2027-03-01"],
  cola: ["drinks", "pcs", 60, 24, 0.35, 1, "5280000010185", null],
  lemonade: ["drinks", "pcs", 10, 6, 1.1, 2.5, "5280000010192", "2027-01-05"],
  sparkling: ["drinks", "pcs", 36, 12, 0.3, 1, "5280000010208", null],
  icedTea: ["drinks", "pcs", 22, 10, 0.6, 1.5, "5280000010215", null],
  energy: ["drinks", "pcs", 5, 12, 0.9, 2, "5280000010222", null],
  chips: ["snacks", "pcs", 40, 15, 0.25, 0.75, "5280000010239", null],
  cookies: ["snacks", "packs", 16, 6, 1.2, 2.5, "5280000010246", null],
  nuts: ["snacks", "packs", 9, 4, 2.8, 4.5, "5280000010253", null],
  crackers: ["snacks", "packs", 0, 5, 0.7, 1.5, "5280000010260", null],
  gum: ["snacks", "pcs", 48, 20, 0.15, 0.5, "5280000010277", null],
  honey: ["other", "pcs", 6, null, 4, 6.5, "5280000010284", null],
  lids: ["other", "packs", 7, 5, 1.2, 2, "5280000010291", null],
  flour: ["bakery", "kg", 12.5, 5, 0.7, 1.2, "5280000010307", null],
  olives: ["snacks", "kg", 3.5, null, 3, 5, "5280000010314", null],
};

/** The sample shop's categories and products, named in the page's language. */
export function sampleProductData(dict: Dictionary): SampleShop {
  const names = dict.products.sampleCategories;
  const categories: Category[] = (Object.keys(names) as SampleCategoryId[]).map((id) => ({ id, name: names[id] }));

  const fromDashboard: Product[] = dashboardProducts.map(({ id, quantity, reorderLevel, unitCost, unitPrice }) => {
    const { category, unit, sku, expiresOn } = dashboardDetails[id];
    return {
      id,
      name: dict.dashboard.sampleProducts[id],
      sku,
      categoryId: category,
      unit,
      quantity,
      reorderLevel,
      unitCost,
      unitPrice,
      expiresOn,
    };
  });

  const extras: Product[] = (Object.keys(extraProducts) as ExtraProductId[]).map((id) => {
    const [categoryId, unit, quantity, reorderLevel, unitCost, unitPrice, sku, expiresOn] = extraProducts[id];
    return { id, name: dict.products.sampleProducts[id], sku, categoryId, unit, quantity, reorderLevel, unitCost, unitPrice, expiresOn };
  });

  return { categories, products: [...fromDashboard, ...extras], stockChanges: sampleStockChanges(dict) };
}
