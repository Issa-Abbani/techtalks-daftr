/*
 * A product's stock status, by Ledger's StatusBadge rule. It lives in one shared function
 * so every screen (dashboard, products) agrees on which word a product gets.
 */

export type StockStatus = "healthy" | "low" | "out" | "expired";

export type StockLevel = {
  quantity: number;
  /** At or below this quantity the product needs reordering. */
  reorderLevel: number;
  /** After this the product can't be sold. */
  expiresAt?: Date;
};

/**
 * Expired beats Out of stock beats Low stock beats Healthy.
 * `today` is passed in rather than read here, so the status matches the time the numbers are from.
 */
export function stockStatus({ quantity, reorderLevel, expiresAt }: StockLevel, today: Date): StockStatus {
  if (expiresAt && expiresAt < today) return "expired";
  if (quantity <= 0) return "out";
  if (quantity <= reorderLevel) return "low";
  return "healthy";
}
