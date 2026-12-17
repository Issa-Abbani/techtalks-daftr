import { api, ApiError } from "@/lib/api";
import type { Application, BusinessStatus } from "@/lib/applications-api";
import type { Payment } from "@/lib/billing-api";
import { todayIso, type PaymentMethod } from "@/lib/billing";

/*
 * The God dashboard (backend: /api/admin). Only platform admins get answers; anyone else
 * gets 404, as if the address didn't exist.
 *   isPlatformAdmin   GET   /api/admin/me
 *   listBusinesses    GET   /api/admin/businesses?status&search&page
 *   getBusiness       GET   /api/admin/businesses/:id
 *   createBusiness    POST  /api/admin/businesses
 *   changeStatus      POST  /api/admin/businesses/:id/{approve|decline|suspend|unsuspend}
 *   changePlan        PATCH /api/admin/businesses/:id/plan
 *   recordPayment     POST  /api/admin/businesses/:id/payments
 *   voidPayment       POST  /api/admin/businesses/:id/payments/:paymentId/void
 *   listExpiring      GET   /api/admin/expiring?days=7
 */

export type Plan = "starter" | "business" | "plus";
export const PLANS: Plan[] = ["starter", "business", "plus"];
export type StatusAction = "approve" | "decline" | "suspend" | "unsuspend";

export type AdminBusiness = {
  id: string;
  name: string;
  /** Today's plan (Starter once a paid plan has ended). */
  plan: Plan;
  /** The plan last paid for or set by hand, and its last paid day (null: no end). */
  paidPlan: Plan;
  paidUntil: string | null;
  status: BusinessStatus;
  createdAt: string;
  suspendedReason: string | null;
  suspendedAt: string | null;
  ownerEmail: string | null;
  application: Application | null;
};

export type AdminBusinessDetail = AdminBusiness & {
  memberCount: number;
  ownerSignedUpAt: string | null;
  applications: Application[];
  payments: AdminPayment[];
  /** The AI assistant's switch for this business. */
  assistantEnabled: boolean;
};

export type AdminPayment = Payment & {
  note: string | null;
  recordedBy: string | null;
  voidedAt: string | null;
  voidReason: string | null;
};

export type PaymentInput = {
  plan: "business" | "plus";
  months: number;
  amount: number;
  currency: "USD" | "LBP";
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  paidOn: string;
};

/** A business to create with its owner's login, ready to use: no confirmation email, no application. */
export type NewBusiness = { name: string; ownerEmail: string; password: string; currency: "USD" | "LBP" };

export type BusinessPage = {
  items: AdminBusiness[];
  total: number;
  page: number;
  pageCount: number;
  counts: Record<BusinessStatus, number>;
};

/** Whether the signed-in user may open the God dashboard. */
export async function isPlatformAdmin(): Promise<boolean> {
  try {
    await api("/api/admin/me");
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false;
    throw error;
  }
}

export function listBusinesses(
  status: BusinessStatus,
  search: string,
  page: number,
) {
  return api<BusinessPage>("/api/admin/businesses", {
    query: { status, search, page },
  });
}

export function getBusiness(id: string) {
  return api<AdminBusinessDetail>(
    `/api/admin/businesses/${encodeURIComponent(id)}`,
  );
}

export function createBusiness(input: NewBusiness) {
  return api<AdminBusinessDetail>("/api/admin/businesses", { method: "POST", body: input });
}

export function changeStatus(
  id: string,
  action: StatusAction,
  reason?: string,
) {
  return api<AdminBusinessDetail>(
    `/api/admin/businesses/${encodeURIComponent(id)}/${action}`,
    {
      method: "POST",
      body: reason ? { reason } : {},
    },
  );
}

export function changePlan(id: string, plan: Plan) {
  return api<AdminBusinessDetail>(
    `/api/admin/businesses/${encodeURIComponent(id)}/plan`,
    {
      method: "PATCH",
      body: { plan },
    },
  );
}

export function recordPayment(id: string, input: PaymentInput) {
  return api<AdminBusinessDetail>(`/api/admin/businesses/${encodeURIComponent(id)}/payments`, { method: "POST", body: input });
}

export function voidPayment(id: string, paymentId: string, reason: string) {
  return api<AdminBusinessDetail>(`/api/admin/businesses/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}/void`, {
    method: "POST",
    body: reason ? { reason } : {},
  });
}

/** Paid plans that end within 7 days or ended in the last 30, soonest first. */
export function listExpiring() {
  return api<{ items: AdminBusiness[] }>("/api/admin/expiring", { query: { days: 7 } });
}

/** Turns the AI assistant on or off for one business. */
export function setAssistantEnabled(id: string, enabled: boolean) {
  return api<AdminBusinessDetail>(`/api/admin/businesses/${encodeURIComponent(id)}/assistant`, { method: "PATCH", body: { enabled } });
}

/** WhatsApp link for a phone like +96170123456. */
export function whatsAppLink(phone: string) {
  return `https://wa.me/${phone.replace(/[^0-9]/g, "")}`;
}

// ---------------------------------------------------------------------------
// Sample builds (NEXT_PUBLIC_DATA_SOURCE=sample): a few in-memory businesses, so the
// God dashboard can be tried and tested without a backend. Forgotten on reload.
// ---------------------------------------------------------------------------

const day = (n: number) => new Date(Date.UTC(2026, 11, n, 9)).toISOString();
const sampleApp = (
  n: number,
  ownerName: string,
  phone: string,
  businessType: Application["businessType"],
  city: string,
): Application => ({
  id: `sample-app-${n}`,
  submittedAt: day(n),
  ownerName,
  phone,
  businessType,
  city,
  employees: "2-5",
  notes: null,
  decision: null,
  decisionReason: null,
  decidedAt: null,
});

let sampleBusinesses: AdminBusinessDetail[] = [
  {
    name: "Buzzy Beans",
    status: "pending" as const,
    app: sampleApp(10, "Rami Haddad", "+96170123456", "cafe", "Beirut, Hamra"),
  },
  {
    name: "Mini Market Sami",
    status: "pending" as const,
    app: sampleApp(11, "Sami Khoury", "+96171999888", "grocery", "Jounieh"),
  },
  {
    name: "Pharmacie Nour",
    status: "approved" as const,
    app: {
      ...sampleApp(3, "Nour Saad", "+96176111222", "pharmacy", "Tripoli"),
      decision: "approved" as const,
      decidedAt: day(4),
    },
  },
  {
    name: "Old Shop",
    status: "suspended" as const,
    app: {
      ...sampleApp(1, "Karim Aoun", "+96103222333", "other", "Saida"),
      decision: "approved" as const,
      decidedAt: day(2),
    },
  },
].map(({ name, status, app }, index) => ({
  id: `sample-business-${index + 1}`,
  name,
  plan: "starter" as Plan,
  paidPlan: "starter" as Plan,
  paidUntil: null as string | null,
  status,
  createdAt: app.submittedAt,
  suspendedReason: status === "suspended" ? "Unpaid" : null,
  suspendedAt: status === "suspended" ? day(12) : null,
  ownerEmail: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`,
  application: app,
  memberCount: 1,
  ownerSignedUpAt: app.submittedAt,
  applications: [app],
  payments: [] as AdminPayment[],
  assistantEnabled: true,
}));

export function sampleListBusinesses(
  status: BusinessStatus,
  search: string,
  page: number,
): Promise<BusinessPage> {
  const q = search.trim().toLowerCase();
  const matches = sampleBusinesses.filter(
    (b) =>
      b.status === status &&
      (!q ||
        [
          b.name,
          b.ownerEmail ?? "",
          b.application?.ownerName ?? "",
          b.application?.phone ?? "",
        ].some((s) => s.toLowerCase().includes(q))),
  );
  const counts = {
    applying: 0,
    pending: 0,
    approved: 0,
    declined: 0,
    suspended: 0,
  };
  for (const b of sampleBusinesses) counts[b.status] += 1;
  return Promise.resolve({
    items: structuredClone(matches.slice((page - 1) * 20, page * 20)),
    total: matches.length,
    page,
    pageCount: Math.max(1, Math.ceil(matches.length / 20)),
    counts,
  });
}

export function sampleGetBusiness(id: string): Promise<AdminBusinessDetail> {
  const found = sampleBusinesses.find((b) => b.id === id);
  return found
    ? Promise.resolve(structuredClone(found))
    : Promise.reject(new ApiError(404, "Not found.", "business_not_found"));
}

export function sampleCreateBusiness({ name, ownerEmail }: NewBusiness): Promise<AdminBusinessDetail> {
  if (sampleBusinesses.some((b) => b.ownerEmail === ownerEmail)) {
    return Promise.reject(new ApiError(409, "An account with this email already exists.", "already_exists"));
  }
  const now = new Date().toISOString();
  const created: AdminBusinessDetail = {
    id: `sample-business-${sampleBusinesses.length + 1}`,
    name,
    plan: "starter",
    paidPlan: "starter",
    paidUntil: null,
    status: "approved",
    createdAt: now,
    suspendedReason: null,
    suspendedAt: null,
    ownerEmail,
    application: null,
    memberCount: 1,
    ownerSignedUpAt: now,
    applications: [],
    payments: [],
    assistantEnabled: true,
  };
  sampleBusinesses = [created, ...sampleBusinesses];
  return sampleGetBusiness(created.id);
}

export function sampleChangeStatus(
  id: string,
  action: StatusAction,
  reason?: string,
): Promise<AdminBusinessDetail> {
  sampleBusinesses = sampleBusinesses.map((b) => {
    if (b.id !== id) return b;
    const next = {
      approve: "approved",
      decline: "declined",
      suspend: "suspended",
      unsuspend: "approved",
    }[action] as BusinessStatus;
    const decided = action === "approve" || action === "decline";
    const app =
      b.application && decided
        ? {
            ...b.application,
            decision: next as "approved" | "declined",
            decisionReason: action === "decline" ? (reason ?? null) : null,
            decidedAt: new Date().toISOString(),
          }
        : b.application;
    return {
      ...b,
      status: next,
      suspendedReason: next === "suspended" ? (reason ?? null) : null,
      suspendedAt: next === "suspended" ? new Date().toISOString() : null,
      application: app,
      applications: app ? [app, ...b.applications.slice(1)] : b.applications,
    };
  });
  return sampleGetBusiness(id);
}

export function sampleChangePlan(
  id: string,
  plan: Plan,
): Promise<AdminBusinessDetail> {
  sampleBusinesses = sampleBusinesses.map((b) =>
    b.id === id ? { ...b, plan } : b,
  );
  return sampleGetBusiness(id);
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const monthsLater = (start: string, months: number) => {
  const d = new Date(`${start}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return addDays(d.toISOString().slice(0, 10), -1);
};
const effective = (b: AdminBusinessDetail): Plan => (b.paidPlan !== "starter" && b.paidUntil && b.paidUntil < todayIso() ? "starter" : b.paidPlan);

// Pharmacie Nour's Business plan ends in 5 days, so the Renewals tab has someone to call.
sampleBusinesses = sampleBusinesses.map((b) => {
  if (b.name !== "Pharmacie Nour") return b;
  const paidUntil = addDays(todayIso(), 5);
  const start = addDays(todayIso(), -25);
  const payment: AdminPayment = { id: "sample-admin-pay-1", plan: "business", months: 1, amount: 20, currency: "USD", method: "omt", reference: "OMT-5521", paidOn: start, periodStart: start, periodEnd: paidUntil, createdAt: `${start}T09:00:00Z`, voided: false, note: null, recordedBy: "admin@example.com", voidedAt: null, voidReason: null };
  return { ...b, plan: "business", paidPlan: "business", paidUntil, payments: [payment] };
});

export function sampleRecordPayment(id: string, input: PaymentInput): Promise<AdminBusinessDetail> {
  const found = sampleBusinesses.find((b) => b.id === id);
  if (!found) return Promise.reject(new ApiError(404, "Not found.", "business_not_found"));
  if (found.status !== "approved" && found.status !== "suspended") return Promise.reject(new ApiError(409, "Approve the business first.", "status_conflict"));
  const today = todayIso();
  const start = found.paidPlan === input.plan && found.paidUntil && found.paidUntil >= today ? addDays(found.paidUntil, 1) : today;
  const end = monthsLater(start, input.months);
  const payment: AdminPayment = { id: `sample-admin-pay-${Date.now()}`, ...input, periodStart: start, periodEnd: end, createdAt: new Date().toISOString(), voided: false, recordedBy: "admin@example.com", voidedAt: null, voidReason: null };
  sampleBusinesses = sampleBusinesses.map((b) => (b.id === id ? { ...b, paidPlan: input.plan, paidUntil: end, plan: input.plan, payments: [payment, ...b.payments] } : b));
  return sampleGetBusiness(id);
}

export function sampleVoidPayment(id: string, paymentId: string, reason: string): Promise<AdminBusinessDetail> {
  sampleBusinesses = sampleBusinesses.map((b) => {
    if (b.id !== id) return b;
    const payments = b.payments.map((p) => (p.id === paymentId ? { ...p, voided: true, voidedAt: new Date().toISOString(), voidReason: reason || null } : p));
    const previous = payments.find((p) => !p.voided);
    const next = { ...b, payments, paidPlan: (previous?.plan ?? "starter") as Plan, paidUntil: previous?.periodEnd ?? null };
    return { ...next, plan: effective(next) };
  });
  return sampleGetBusiness(id);
}

export function sampleListExpiring(): Promise<{ items: AdminBusiness[] }> {
  const today = todayIso();
  const items = sampleBusinesses
    .filter((b) => b.status === "approved" && b.paidPlan !== "starter" && b.paidUntil && b.paidUntil >= addDays(today, -30) && b.paidUntil <= addDays(today, 7))
    .sort((a, b) => (a.paidUntil! < b.paidUntil! ? -1 : 1));
  return Promise.resolve({ items: structuredClone(items) });
}

export function sampleSetAssistantEnabled(id: string, enabled: boolean): Promise<AdminBusinessDetail> {
  sampleBusinesses = sampleBusinesses.map((b) => (b.id === id ? { ...b, assistantEnabled: enabled } : b));
  return sampleGetBusiness(id);
}
