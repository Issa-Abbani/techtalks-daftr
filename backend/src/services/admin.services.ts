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
  return data;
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
  const { data, error } = await supabase
    .from("organization")
    .update({ plan })
    .eq("id", orgId)
    .is("deleted_at", null)
    .select("id");
  if (error) throw fromPostgrestError(error);
  if (!data?.length) throw new HttpError(404, "That business doesn't exist.", "business_not_found");
  return getBusiness(orgId);
}
