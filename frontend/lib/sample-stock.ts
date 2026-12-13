import { sampleAsOf } from "@/lib/sample-dashboard";
import { dayOf, daysBefore } from "@/lib/sales";
import type { Dictionary } from "@/lib/i18n";
import type { StockChange, StockChangeType } from "@/lib/stock";

/*
 * Made-up stock changes for the Stock page's history until the backend lists the real ones
 * (stock_movement). Fixed times, so the history is the same on the server and in the browser.
 * The sample's stock levels already include them.
 */

type ReasonKey = keyof Dictionary["stock"]["sampleReasons"];

// [product, type, change, reason, days before the sample's "today", time]
const rows: [string, StockChangeType, number, ReasonKey | null, number, string][] = [
  ["milk", "restock", 24, "weeklyDelivery", 0, "08:15"],
  ["croissant", "restock", 30, null, 0, "07:05"],
  ["yogurt", "waste", -3, "expired", 1, "20:40"],
  ["flour", "restock", 10, "weeklyDelivery", 2, "09:30"],
  ["cups", "adjustment", -2, "shelfCount", 2, "18:10"],
  ["water", "restock", 48, null, 3, "08:45"],
  ["bagel", "waste", -4, "damaged", 3, "19:55"],
  ["olives", "adjustment", 0.5, "shelfCount", 4, "17:20"],
  ["cola", "restock", 24, "weeklyDelivery", 5, "08:30"],
  ["labneh", "waste", -1, "damaged", 6, "12:10"],
  ["honey", "initial", 6, null, 8, "10:00"],
  ["croissant", "restock", 30, null, 9, "07:00"],
];

/** The sample shop's stock changes, with reasons in the page's language. */
export function sampleStockChanges(dict: Dictionary): StockChange[] {
  const today = dayOf(sampleAsOf);
  return rows.map(([productId, type, quantityDelta, reason, daysAgo, time], i) => ({
    id: `stock-${i + 1}`,
    productId,
    type,
    quantityDelta,
    reason: reason ? dict.stock.sampleReasons[reason] : null,
    at: new Date(`${daysBefore(today, daysAgo)}T${time}:00+02:00`).toISOString(), // Lebanon is UTC+2 in winter
  }));
}
