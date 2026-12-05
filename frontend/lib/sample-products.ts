import type { Dictionary } from "@/lib/i18n";
import type { Category, Product, UnitId } from "@/lib/products";
import { sampleProducts as dashboardProducts, type SampleProductId } from "@/lib/sample-dashboard";

/*
 * The Products screen's starting data until the backend sends a shop's real products.
 *
 * It's the dashboard's sample shop (the same 8 products with the same stock and prices, so the
 * two screens agree) plus more products, so there are several pages to browse. Names come from
 * the locale files so they follow the page's language; once the owner edits one it's theirs.
 */

type SampleCategoryId = keyof Dictionary["products"]["sampleCategories"];
type ExtraProductId = keyof Dictionary["products"]["sampleProducts"];

// Category and unit for the dashboard's 8 products (the dashboard doesn't need them).
const dashboardDetails: Record<SampleProductId, { category: SampleCategoryId; unit: UnitId }> = {
  espresso: { category: "coffee", unit: "packs" },
  croissant: { category: "bakery", unit: "pcs" },
  milk: { category: "dairy", unit: "pcs" },
  water: { category: "drinks", unit: "pcs" },
  oatMilk: { category: "dairy", unit: "pcs" },
  chocolate: { category: "snacks", unit: "pcs" },
  juice: { category: "drinks", unit: "pcs" },
  syrup: { category: "coffee", unit: "pcs" },
};

// [category, unit, in stock, reorder level, cost per unit, price per unit]
type Row = [SampleCategoryId, UnitId, number, number, number, number];

const extraProducts: Record<ExtraProductId, Row> = {
  greenTea: ["coffee", "boxes", 14, 5, 2.5, 4],
  blackTea: ["coffee", "packs", 6, 4, 3, 5],
  groundCoffee: ["coffee", "packs", 11, 6, 4, 7],
  sugar: ["other", "packs", 20, 8, 0.9, 1.5],
  cups: ["other", "packs", 3, 5, 2, 3],
  napkins: ["other", "packs", 12, 4, 1, 1.75],
  muffin: ["bakery", "pcs", 8, 6, 0.9, 2.25],
  bagel: ["bakery", "pcs", 0, 6, 0.5, 1.5],
  bread: ["bakery", "pcs", 15, 8, 0.6, 1.25],
  halloumi: ["dairy", "pcs", 7, 5, 2.2, 3.5],
  yogurt: ["dairy", "pcs", 18, 6, 0.8, 1.5],
  labneh: ["dairy", "pcs", 4, 5, 1.8, 3],
  butter: ["dairy", "pcs", 9, 4, 1.6, 2.5],
  cola: ["drinks", "pcs", 60, 24, 0.35, 1],
  lemonade: ["drinks", "pcs", 10, 6, 1.1, 2.5],
  sparkling: ["drinks", "pcs", 36, 12, 0.3, 1],
  icedTea: ["drinks", "pcs", 22, 10, 0.6, 1.5],
  energy: ["drinks", "pcs", 5, 12, 0.9, 2],
  chips: ["snacks", "pcs", 40, 15, 0.25, 0.75],
  cookies: ["snacks", "packs", 16, 6, 1.2, 2.5],
  nuts: ["snacks", "packs", 9, 4, 2.8, 4.5],
  crackers: ["snacks", "packs", 0, 5, 0.7, 1.5],
  gum: ["snacks", "pcs", 48, 20, 0.15, 0.5],
  honey: ["other", "pcs", 6, 3, 4, 6.5],
  lids: ["other", "packs", 7, 5, 1.2, 2],
  flour: ["bakery", "kg", 12.5, 5, 0.7, 1.2],
  olives: ["snacks", "kg", 3.5, 2, 3, 5],
};

/** The sample shop's categories and products, named in the page's language. */
export function sampleProductData(dict: Dictionary): { categories: Category[]; products: Product[] } {
  const names = dict.products.sampleCategories;
  const categories: Category[] = (Object.keys(names) as SampleCategoryId[]).map((id) => ({ id, name: names[id] }));

  const fromDashboard: Product[] = dashboardProducts.map(({ id, quantity, reorderLevel, unitCost, unitPrice }) => ({
    id,
    name: dict.dashboard.sampleProducts[id],
    categoryId: dashboardDetails[id].category,
    unit: dashboardDetails[id].unit,
    quantity,
    reorderLevel,
    unitCost,
    unitPrice,
  }));

  const extras: Product[] = (Object.keys(extraProducts) as ExtraProductId[]).map((id) => {
    const [categoryId, unit, quantity, reorderLevel, unitCost, unitPrice] = extraProducts[id];
    return { id, name: dict.products.sampleProducts[id], categoryId, unit, quantity, reorderLevel, unitCost, unitPrice };
  });

  return { categories, products: [...fromDashboard, ...extras] };
}
