import { api } from "@/lib/api";

/*
 * Applying to use Daftr (backend: /api/applications). A new business starts as "applying";
 * the owner sends the form on /apply and a platform admin approves or declines it.
 *   getMyApplication   GET  /api/applications/mine
 *   submitApplication  POST /api/applications
 */

export type BusinessStatus =
  "applying" | "pending" | "approved" | "declined" | "suspended";
export const BUSINESS_TYPES = [
  "cafe",
  "grocery",
  "pharmacy",
  "bakery",
  "clothing",
  "other",
] as const;
export const EMPLOYEE_RANGES = ["1", "2-5", "6-20", "20+"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
export type EmployeeRange = (typeof EMPLOYEE_RANGES)[number];

export type Application = {
  id: string;
  submittedAt: string;
  ownerName: string;
  phone: string;
  businessType: BusinessType;
  city: string;
  employees: EmployeeRange | null;
  notes: string | null;
  decision: "approved" | "declined" | null;
  decisionReason: string | null;
  decidedAt: string | null;
};

export type MyApplication = {
  status: BusinessStatus;
  suspendedReason: string | null;
  isOwner: boolean;
  /** The latest application (owner only). */
  application: Application | null;
};

export type ApplicationInput = {
  ownerName: string;
  phone: string;
  businessType: BusinessType;
  city: string;
  employees: EmployeeRange | null;
  notes: string | null;
};

export function getMyApplication() {
  return api<MyApplication>("/api/applications/mine");
}

export function submitApplication(input: ApplicationInput) {
  return api<MyApplication>("/api/applications", {
    method: "POST",
    body: input,
  });
}

/** The phone as the backend keeps it: spaces, dashes, dots and brackets removed. */
export function tidyPhone(value: string) {
  return value.replace(/[\s\-().]/g, "");
}

/** "+" then 6 to 15 digits, e.g. +96170123456 (same rule as the backend and database). */
export function isPhone(value: string) {
  return /^\+[0-9]{6,15}$/.test(tidyPhone(value));
}

// ---------------------------------------------------------------------------
// Sample builds (NEXT_PUBLIC_DATA_SOURCE=sample): an in-memory business that hasn't applied
// yet, so /apply can be tried and tested without a backend. Forgotten on reload.
// ---------------------------------------------------------------------------

let sampleState: MyApplication = {
  status: "applying",
  suspendedReason: null,
  isOwner: true,
  application: null,
};

export function sampleGetMyApplication(): Promise<MyApplication> {
  return Promise.resolve(structuredClone(sampleState));
}

export function sampleSubmitApplication(
  input: ApplicationInput,
): Promise<MyApplication> {
  sampleState = {
    status: "pending",
    suspendedReason: null,
    isOwner: true,
    application: {
      id: `sample-${Date.now()}`,
      submittedAt: new Date().toISOString(),
      ...input,
      phone: tidyPhone(input.phone),
      decision: null,
      decisionReason: null,
      decidedAt: null,
    },
  };
  return sampleGetMyApplication();
}
