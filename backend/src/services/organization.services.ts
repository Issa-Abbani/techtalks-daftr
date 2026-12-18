import type { SupabaseClient, User } from "@supabase/supabase-js";
import { supabase } from "../config/supabase.js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

interface OrganizationUpdate {
  name?: string;
  currency?: "USD" | "LBP";
  /** null clears it. */
  description?: string | null;
  /** A hex colour like "#0b6b63"; null goes back to the default. */
  brandColor?: string | null;
}

/** What the business says about itself and its colour (org_theme: primary_color, extra_settings.description). */
export interface Brand {
  description: string | null;
  brandColor: string | null;
}

type Theme = { primary_color: string | null; extra_settings: Record<string, unknown> } | null;

async function readTheme(db: SupabaseClient, orgId: string): Promise<Theme> {
  const { data, error } = await db
    .from("org_theme")
    .select("primary_color, extra_settings")
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return data;
}

function brandOf(theme: Theme): Brand {
  const description = theme?.extra_settings.description;
  return {
    description: typeof description === "string" ? description : null,
    brandColor: theme?.primary_color ?? null,
  };
}

export async function getBrand(db: SupabaseClient, orgId: string): Promise<Brand> {
  return brandOf(await readTheme(db, orgId));
}

export async function updateOrganization(db: SupabaseClient, orgId: string, changes: OrganizationUpdate) {
  const { description, brandColor, ...details } = changes;

  let theme = await readTheme(db, orgId);
  if (description !== undefined || brandColor !== undefined) {
    // extra_settings holds other settings too: change only the description in it.
    const update: { primary_color?: string | null; extra_settings?: Record<string, unknown> } = {};
    if (brandColor !== undefined) update.primary_color = brandColor;
    if (description !== undefined) {
      const settings = { ...theme?.extra_settings };
      if (description === null) delete settings.description;
      else settings.description = description;
      update.extra_settings = settings;
    }
    const { data, error } = await db
      .from("org_theme")
      .update(update)
      .eq("org_id", orgId)
      .select("primary_color, extra_settings")
      .single();
    if (error) throw fromPostgrestError(error, { PGRST116: "You don't have permission to change this business." });
    theme = data;
  }

  const columns = "id, name, slug, currency, plan, created_at";
  // With only the brand to change, the business is read back unchanged.
  const { data, error } =
    details.name !== undefined || details.currency !== undefined
      ? await db.from("organization").update(details).eq("id", orgId).select(columns).single()
      : await db.from("organization").select(columns).eq("id", orgId).single();

  if (error) throw fromPostgrestError(error, { PGRST116: "You don't have permission to change this business." });
  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    currency: data.currency,
    plan: data.plan,
    createdAt: data.created_at,
    ...brandOf(theme),
  };
}

/** The name the person goes by, kept with their login (profiles has no name column). Null until they set one. */
export function nameOf(user: User): string | null {
  const name = user.user_metadata?.name;
  return typeof name === "string" && name.trim() !== "" ? name : null;
}

/** Saves the signed-in person's name with their login. Their other login details stay as they are. */
export async function updateMyName(userId: string, name: string) {
  const { data, error } = await supabase.auth.admin.updateUserById(userId, { user_metadata: { name } });
  if (error) throw new HttpError(500, "Couldn't save your name. Try again.", "profile_failed");
  return { name: nameOf(data.user) };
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
