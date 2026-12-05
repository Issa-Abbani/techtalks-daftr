import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { RequestContext } from "../lib/context.js";

// What the auth middleware puts on res.locals for the handlers after it.
declare global {
  namespace Express {
    interface Locals {
      user: User;
      accessToken: string;
      /** Supabase client acting as the signed-in user (RLS applies). */
      db: SupabaseClient;
      /** Set by loadContext. */
      context: RequestContext;
    }
  }
}

export {};
