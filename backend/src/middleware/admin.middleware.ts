import type { RequestHandler } from "express";
import { supabase } from "../config/supabase.js";
import { HttpError } from "../lib/http-error.js";

/**
 * True while ADMIN_OPEN_FOR_TESTING=true is set in backend/.env: every signed-in user then counts
 * as a platform admin. Only for building and testing with demo data. Turn it off, and add the
 * real admin to platform_admin, before real businesses sign up.
 */
export function adminOpenForTesting(): boolean {
  return process.env.ADMIN_OPEN_FOR_TESTING === "true";
}

/** Whether this user is a platform admin (in platform_admin, or anyone while open for testing). */
export async function isPlatformAdmin(userId: string): Promise<boolean> {
  if (adminOpenForTesting()) return true;
  const { data, error } = await supabase.from("platform_admin").select("user_id").eq("user_id", userId).maybeSingle();
  if (error) throw new HttpError(500, "Something went wrong on our side. Try again in a minute.", "internal_error");
  return data !== null;
}

/**
 * Lets only platform admins through. Use after requireAuth.
 * Anyone else gets the same 404 as an unknown address, so the God dashboard's existence isn't revealed.
 */
export const requirePlatformAdmin: RequestHandler = async (_req, res, next) => {
  if (!(await isPlatformAdmin(res.locals.user.id))) {
    throw new HttpError(404, "Not found.", "not_found");
  }
  next();
};
