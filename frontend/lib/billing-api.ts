import { api } from "@/lib/api";
import { todayIso, type Plan, type PaymentMethod } from "@/lib/billing";

/*
 * The owner's plan payments (backend: GET /api/organizations/me/payments, owner only).
 * The plan and paid-until date themselves come with "me" (lib/me.ts).
 */

export type Payment = {
  id: string;
  plan: Exclude<Plan, "starter">;
  months: number;
  amount: number;
  currency: "USD" | "LBP";
  method: PaymentMethod;
  reference: string | null;
  paidOn: string;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  voided: boolean;
};

export function getMyPayments() {
  return api<{ items: Payment[] }>("/api/organizations/me/payments");
}

// ---------------------------------------------------------------------------
// Sample builds (NEXT_PUBLIC_DATA_SOURCE=sample): a shop on Business with two payments.
// ---------------------------------------------------------------------------

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function sampleSubscription() {
  const today = todayIso();
  const paidUntil = addDays(today, 40);
  const payments: Payment[] = [
    { id: "sample-pay-2", plan: "business", months: 1, amount: 20, currency: "USD", method: "whish", reference: "W-88412", paidOn: addDays(today, -10), periodStart: addDays(today, 10), periodEnd: paidUntil, createdAt: `${addDays(today, -10)}T10:00:00Z`, voided: false },
    { id: "sample-pay-1", plan: "business", months: 1, amount: 20, currency: "USD", method: "cash", reference: null, paidOn: addDays(today, -20), periodStart: addDays(today, -20), periodEnd: addDays(today, 9), createdAt: `${addDays(today, -20)}T10:00:00Z`, voided: false },
  ];
  return { plan: "business" as Plan, paidPlan: "business" as Plan, paidUntil, payments };
}
