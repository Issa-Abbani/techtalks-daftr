import { expiresAtOf, type Product } from "@/lib/products";
import { stockStatus, type StockLevel, type StockStatus } from "@/lib/stock-status";

/*
 * Turns a shop's products into the numbers the dashboard shows. Pure maths with no
 * formatting, so it works the same with the sample shop and the real one from the backend.
 */

export type ProductFigures<Id extends string = string> = StockLevel & {
  id: Id;
  /** What one unit cost the shop, in dollars. */
  unitCost: number;
  /** What one unit sells for, in dollars. */
  unitPrice: number;
  /** Units sold in the last 7 days. */
  soldLast7Days: number;
};

export type ProductSummary<Id extends string = string> = ProductFigures<Id> & {
  status: StockStatus;
  /** Sales in the last 7 days, in dollars. */
  sales: number;
  /** Days until it runs out at last week's pace, or null when it didn't sell. */
  daysLeft: number | null;
};

// Most urgent first: you can't sell expired or out-of-stock products at all.
const urgency: Record<StockStatus, number> = { expired: 0, out: 1, low: 2, healthy: 3 };

/**
 * A shop's products as the dashboard counts them, with the units each sold in the last 7 days
 * (summarizeWeek's unitsByProduct). No reorder level counts as 0: only "Out of stock" applies.
 * Costs are 0 for people who may not see them; the dashboard then doesn't show stock value or profit.
 */
export function figuresOf(products: Product[], unitsSold: Record<string, number>): ProductFigures[] {
  return products.map((product) => ({
    id: product.id,
    quantity: product.quantity,
    reorderLevel: product.reorderLevel ?? 0,
    expiresAt: expiresAtOf(product),
    unitCost: product.unitCost ?? 0,
    unitPrice: product.unitPrice,
    soldLast7Days: unitsSold[product.id] ?? 0,
  }));
}

export function summarizeShop<Id extends string>(products: ProductFigures<Id>[], asOf: Date) {
  const rows: ProductSummary<Id>[] = products.map((product) => {
    const perDay = product.soldLast7Days / 7;
    return {
      ...product,
      status: stockStatus(product, asOf),
      sales: product.soldLast7Days * product.unitPrice,
      daysLeft: perDay > 0 ? product.quantity / perDay : null,
    };
  });
  const soonestFirst = (a: ProductSummary<Id>, b: ProductSummary<Id>) =>
    (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity);

  return {
    productCount: products.length,
    stockValue: rows.reduce((total, row) => total + row.quantity * row.unitCost, 0),
    soldThisWeek: rows.reduce((total, row) => total + row.sales, 0),
    /** Low and out of stock, most urgent first, then soonest to run out. */
    runningLow: rows
      .filter((row) => row.status === "low" || row.status === "out")
      .sort((a, b) => urgency[a.status] - urgency[b.status] || soonestFirst(a, b)),
    /** Products on the shelf that sold last week, soonest to run out first (Ledger: "days of stock left"). */
    daysLeft: rows.filter((row) => row.daysLeft !== null && row.quantity > 0 && row.status !== "expired").sort(soonestFirst),
    /** The five best sellers by sales in dollars (never units: products are counted in different units). */
    topSellers: rows
      .filter((row) => row.sales > 0)
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 5),
  };
}
