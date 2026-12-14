import type { SupabaseClient } from "@supabase/supabase-js";
import { fromPostgrestError } from "../lib/http-error.js";

interface OrganizationUpdate {
  name?: string;
  currency?: "USD" | "LBP";
}

export async function updateOrganization(db: SupabaseClient, orgId: string, changes: OrganizationUpdate) {
  const { data, error } = await db
    .from("organization")
    .update(changes)
    .eq("id", orgId)
    .select("id, name, slug, currency, plan, created_at")
    .single();

  if (error) throw fromPostgrestError(error, { PGRST116: "You don't have permission to change this business." });
  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    currency: data.currency,
    plan: data.plan,
    createdAt: data.created_at,
  };
}

export async function listPermissions(db: SupabaseClient) {
  const { data, error } = await db.from("permission").select("key, description").order("key");
  if (error) throw fromPostgrestError(error);
  return data;
}

/** The business's subscription payments, newest first (owner only; staff get 403 owner_only). */
export async function listMyPayments(db: SupabaseClient) {
  const { data, error } = await db.rpc("my_payments");
  if (error) throw fromPostgrestError(error);
  return { items: data as unknown[] };
}
