/*
 * Plans and payments: pure helpers shared by the owner's pages and the God dashboard,
 * with no browser or backend code, so the unit tests can run them (tests/unit/billing.test.mts).
 */

export type Plan = "starter" | "business" | "plus";
export const PAID_PLANS = ["business", "plus"] as const;
export const PAYMENT_METHODS = ["cash", "omt", "whish", "bank", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Days before a paid plan ends when the owner starts seeing a reminder. */
export const REMINDER_DAYS = 7;

/** Today's date as YYYY-MM-DD, in UTC like the database's dates. */
export function todayIso(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * What to tell the owner about their paid plan today:
 *   "ending" from REMINDER_DAYS days before the last paid day until that day,
 *   "ended"  for 30 days after it (they're on Starter now),
 *   null     otherwise (Starter, no end date, or plenty of time left).
 */
export function planReminder(paidPlan: Plan, paidUntil: string | null, today: string): "ending" | "ended" | null {
  if (paidPlan === "starter" || !paidUntil) return null;
  const left = daysBetween(today, paidUntil);
  if (left >= 0 && left <= REMINDER_DAYS) return "ending";
  if (left < 0 && left >= -30) return "ended";
  return null;
}

/** An amount like the backend sends it (a number) with at most 2 decimals, e.g. "20" or "1500000". */
export function isAmount(value: string) {
  const n = Number(value.trim());
  return value.trim() !== "" && Number.isFinite(n) && n > 0 && n < 1_000_000_000 && /^\d+(\.\d{1,2})?$/.test(value.trim());
}
