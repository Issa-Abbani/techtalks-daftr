import type { SupabaseClient } from "@supabase/supabase-js";
import type { BusinessStatus } from "../lib/context.js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

export const BUSINESS_TYPES = ["cafe", "grocery", "pharmacy", "bakery", "clothing", "other"] as const;
export const EMPLOYEE_RANGES = ["1", "2-5", "6-20", "20+"] as const;

export interface Application {
  id: string;
  submittedAt: string;
  ownerName: string;
  phone: string;
  businessType: (typeof BUSINESS_TYPES)[number];
  city: string;
  employees: (typeof EMPLOYEE_RANGES)[number] | null;
  notes: string | null;
  decision: "approved" | "declined" | null;
  decisionReason: string | null;
  decidedAt: string | null;
}

export interface MyApplication {
  status: BusinessStatus;
  suspendedReason: string | null;
  isOwner: boolean;
  /** The latest application; only the owner sees it. */
  application: Application | null;
}

export interface ApplicationInput {
  ownerName: string;
  phone: string;
  businessType: (typeof BUSINESS_TYPES)[number];
  city: string;
  employees: (typeof EMPLOYEE_RANGES)[number] | null;
  notes: string | null;
}

/** Where the signed-in user's business stands (my_application() in the database). */
export async function getMyApplication(db: SupabaseClient): Promise<MyApplication> {
  const { data, error } = await db.rpc("my_application");
  if (error) throw fromPostgrestError(error);
  if (!data) throw new HttpError(403, "Your account isn't linked to a business.", "no_organization");
  return data as MyApplication;
}

/** Sends an application; the database checks the owner and the status. Returns the new id. */
export async function submitApplication(db: SupabaseClient, input: ApplicationInput): Promise<string> {
  const { data, error } = await db.rpc("submit_application", {
    p_owner_name: input.ownerName,
    p_phone: input.phone,
    p_business_type: input.businessType,
    p_city: input.city,
    p_employees: input.employees,
    p_notes: input.notes,
  });
  if (error) throw fromPostgrestError(error);
  return data as string;
}
