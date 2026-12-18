import type { ProductFigures } from "@/lib/dashboard";
import type { Dictionary } from "@/lib/i18n";

/*
 * The sample shop's main products, for sample builds (NEXT_PUBLIC_DATA_SOURCE=sample): the products
 * in lib/sample-products.ts start from these, and lib/sample-sales.ts sells each one soldLast7Days
 * times in the week up to sampleAsOf. Every dashboard card showing sample numbers carries the
 * "Sample data" tag (Ledger rule: mark invented numbers). Product names live in the locale files
 * (dashboard.sampleProducts) so they follow the page's language.
 */

export type SampleProductId = keyof Dictionary["dashboard"]["sampleProducts"];

/** When the sample numbers are "from". */
export const sampleAsOf = new Date("2026-12-04T10:42:00+02:00");

export const sampleProducts: ProductFigures<SampleProductId>[] = [
  { id: "espresso", quantity: 9, reorderLevel: 4, unitCost: 18, unitPrice: 30, soldLast7Days: 14 },
  { id: "croissant", quantity: 24, reorderLevel: 10, unitCost: 0.8, unitPrice: 2.5, soldLast7Days: 84 },
  { id: "milk", quantity: 30, reorderLevel: 12, unitCost: 1.2, unitPrice: 1.5, soldLast7Days: 70 },
  { id: "water", quantity: 48, reorderLevel: 24, unitCost: 0.3, unitPrice: 1, soldLast7Days: 56 },
  { id: "oatMilk", quantity: 3, reorderLevel: 6, unitCost: 2.5, unitPrice: 3.5, soldLast7Days: 14 },
  { id: "chocolate", quantity: 4, reorderLevel: 10, unitCost: 0.9, unitPrice: 1.5, soldLast7Days: 21 },
  { id: "juice", quantity: 0, reorderLevel: 4, unitCost: 2, unitPrice: 4, soldLast7Days: 10 },
  { id: "syrup", quantity: 5, reorderLevel: 2, unitCost: 6, unitPrice: 9, soldLast7Days: 3 },
];
