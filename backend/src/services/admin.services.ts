import { supabase } from "../config/supabase.js";
import type { BusinessStatus } from "../lib/context.js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

// Everything here uses the secret-key client: the God dashboard works across all businesses.
// Only call it after requirePlatformAdmin.

export const BUSINESS_STATUSES = ["applying", "pending", "approved", "declined", "suspended"] as const;
export const PLANS = ["starter", "business", "plus"] as const;
export const STATUS_ACTIONS = ["approve", "decline", "suspend", "unsuspend"] as const;
export type StatusAction = (typeof STATUS_ACTIONS)[number];

export const ADMIN_PAGE_SIZE = 20;

export async function listBusinesses(status: BusinessStatus, search: string, page: number) {
  const { data, error } = await supabase.rpc("admin_list_businesses", {
    p_status: status,
    p_search: search,
    p_page: page,
    p_page_size: ADMIN_PAGE_SIZE,
  });
  if (error) throw fromPostgrestError(error);
  const result = data as { items: unknown[]; total: number; counts: Record<BusinessStatus, number> };
  return {
    items: result.items,
    total: result.total,
    page,
    pageCount: Math.max(1, Math.ceil(result.total / ADMIN_PAGE_SIZE)),
    counts: result.counts,
  };
}

export async function getBusiness(orgId: string) {
  const { data, error } = await supabase.rpc("admin_business", { p_org: orgId });
  if (error) throw fromPostgrestError(error);
  if (!data) throw new HttpError(404, "That business doesn't exist.", "business_not_found");
  const { data: org } = await supabase.from("organization").select("assistant_enabled").eq("id", orgId).single();
  return { ...(data as Record<string, unknown>), assistantEnabled: org?.assistant_enabled ?? true };
}

export type NewBusiness = { name: string; ownerEmail: string; password: string; currency: (typeof CURRENCIES)[number] };

/**
 * Creates a business with its owner's login, ready to use: the email counts as confirmed (no email
 * is sent) and the business is approved without an application. The sign-up trigger creates the
 * business, as for any new owner. If a later step fails, everything is removed again.
 */
export async function createBusiness({ name, ownerEmail, password, currency }: NewBusiness) {
  const { data, error } = await supabase.auth.admin.createUser({
    email: ownerEmail,
    password,
    email_confirm: true,
    user_metadata: { organization_name: name, currency },
  });
  if (error) {
    if (error.code === "email_exists" || error.code === "user_already_exists") {
      throw new HttpError(409, "An account with this email already exists.", "already_exists");
    }
    if (error.code === "weak_password") throw new HttpError(400, error.message, "weak_password");
    console.error("createBusiness failed:", error.code, error.message);
    throw new HttpError(500, "Could not create the business. Please try again.", "create_failed");
  }

  let orgId: string | null = null;
  try {
    const { data: profile, error: profileError } = await supabase.from("profiles").select("org_id").eq("id", data.user.id).single();
    if (profileError) throw fromPostgrestError(profileError);
    orgId = profile.org_id as string;
    const { error: approveError } = await supabase.from("organization").update({ status: "approved" }).eq("id", orgId);
    if (approveError) throw fromPostgrestError(approveError);
    return await getBusiness(orgId);
  } catch (failure) {
    if (orgId) {
      const { error: orgError } = await supabase.from("organization").delete().eq("id", orgId);
      if (orgError) console.error(`createBusiness: couldn't remove business ${orgId}:`, orgError.message);
    }
    const { error: userError } = await supabase.auth.admin.deleteUser(data.user.id);
    if (userError) console.error(`createBusiness: couldn't remove login ${data.user.id}:`, userError.message);
    throw failure;
  }
}

/** Turns the AI assistant on or off for one business (on top of the global ASSISTANT_ENABLED switch). */
export async function setAssistantEnabled(orgId: string, enabled: boolean) {
  const { data, error } = await supabase
    .from("organization")
    .update({ assistant_enabled: enabled })
    .eq("id", orgId)
    .is("deleted_at", null)
    .select("id");
  if (error) throw fromPostgrestError(error);
  if (!data?.length) throw new HttpError(404, "That business doesn't exist.", "business_not_found");
  return getBusiness(orgId);
}

/** Approve, decline, suspend or un-suspend. The database refuses moves that don't fit the status (409). */
export async function changeStatus(orgId: string, action: StatusAction, reason: string | null, adminId: string) {
  const { error } = await supabase.rpc("admin_set_status", {
    p_org: orgId,
    p_action: action,
    p_reason: reason,
    p_admin: adminId,
  });
  if (error) throw fromPostgrestError(error);
  return getBusiness(orgId);
}

/**
 * Sets a business's plan. A business already over the new plan's limits keeps what it has;
 * the limits only stop it adding more.
 */
export async function changePlan(orgId: string, plan: (typeof PLANS)[number]) {
  // Set by hand, the plan has no end date (a free pilot, or fixing a mistake); payments set one.
  const { error } = await supabase.rpc("admin_set_plan", { p_org: orgId, p_plan: plan });
  if (error) throw fromPostgrestError(error);
  return getBusiness(orgId);
}

export const PAID_PLANS = ["business", "plus"] as const;
export const PAYMENT_METHODS = ["cash", "omt", "whish", "bank", "other"] as const;
export const CURRENCIES = ["USD", "LBP"] as const;

export type PaymentInput = {
  plan: (typeof PAID_PLANS)[number];
  months: number;
  amount: number;
  currency: (typeof CURRENCIES)[number];
  method: (typeof PAYMENT_METHODS)[number];
  reference: string | null;
  note: string | null;
  paidOn: string;
};

/**
 * Records a payment received outside the app. Sets the plan and moves the paid-until date:
 * paying early for the same plan adds the months after the current end; otherwise they start today.
 * Answers with the business, payments included.
 */
export async function recordPayment(orgId: string, input: PaymentInput, adminId: string) {
  const { error } = await supabase.rpc("admin_record_payment", {
    p_org: orgId,
    p_plan: input.plan,
    p_months: input.months,
    p_amount: input.amount,
    p_currency: input.currency,
    p_method: input.method,
    p_reference: input.reference,
    p_note: input.note,
    p_paid_on: input.paidOn,
    p_admin: adminId,
  });
  if (error) throw fromPostgrestError(error);
  return getBusiness(orgId);
}

/** Voids the latest payment (one recorded by mistake); the plan and date go back to the one before. */
export async function voidPayment(orgId: string, paymentId: string, reason: string | null, adminId: string) {
  const { error } = await supabase.rpc("admin_void_payment", {
    p_org: orgId,
    p_payment: paymentId,
    p_reason: reason,
    p_admin: adminId,
  });
  if (error) throw fromPostgrestError(error);
  return getBusiness(orgId);
}

/** Approved businesses whose paid plan ends within `days` days or ended in the last 30, soonest first. */
export async function listExpiring(days: number) {
  const { data, error } = await supabase.rpc("admin_expiring", { p_days: days });
  if (error) throw fromPostgrestError(error);
  return { items: data as unknown[] };
}
