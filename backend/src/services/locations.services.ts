import type { SupabaseClient } from "@supabase/supabase-js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

/**
 * The location to use when the app doesn't say: the business's only active
 * location. Most shops have one; a business with several must choose.
 */
export async function defaultLocationId(db: SupabaseClient): Promise<string> {
  const { data, error } = await db.from("location").select("id").is("archived_at", null).limit(2);
  if (error) throw fromPostgrestError(error);
  if (data.length === 0) throw new HttpError(400, "Add a location first.", "location_required");
  if (data.length > 1) throw new HttpError(400, "Choose the location.", "location_required");
  return data[0]!.id as string;
}
