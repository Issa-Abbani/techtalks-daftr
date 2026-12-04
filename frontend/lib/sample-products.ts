import type { Dictionary } from "@/lib/i18n";
import type { CategoryId, Product, UnitId } from "@/lib/products";
import { sampleProducts, type SampleProductId } from "@/lib/sample-dashboard";

/*
 * The Products screen's starting list until the backend sends a shop's real products.
 * It's the same shop as the dashboard's sample (same products, stock and prices), so the
 * two screens agree. Here we only add what the dashboard doesn't need: category and unit.
 */

const details: Record<SampleProductId, { category: CategoryId; unit: UnitId }> = {
  espresso: { category: "coffee", unit: "packs" },
  croissant: { category: "bakery", unit: "pcs" },
  milk: { category: "dairy", unit: "pcs" },
  water: { category: "drinks", unit: "pcs" },
  oatMilk: { category: "dairy", unit: "pcs" },
  chocolate: { category: "snacks", unit: "pcs" },
  juice: { category: "drinks", unit: "pcs" },
  syrup: { category: "coffee", unit: "pcs" },
};

/**
 * The sample products, named in the page's language (names come from "dashboard.sampleProducts").
 * Once the owner edits a name it's theirs and stays as typed.
 */
export function sampleProductList(dict: Dictionary): Product[] {
  return sampleProducts.map(({ id, quantity, reorderLevel, unitCost, unitPrice }) => ({
    id,
    name: dict.dashboard.sampleProducts[id],
    ...details[id],
    quantity,
    reorderLevel,
    unitCost,
    unitPrice,
  }));
}
