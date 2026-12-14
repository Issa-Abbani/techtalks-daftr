import type { PostgrestError } from "@supabase/supabase-js";

/** An error with an HTTP status. The error middleware turns it into a JSON response. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown
  ) {
    super(message);
    this.name = "HttpError";
  }
}

// Hints our database functions attach to errors (RAISE ... USING hint = '...'),
// for the ones that mean "not found" rather than "bad input".
const NOT_FOUND_HINTS = new Set([
  "payment_not_found",
  "role_not_found",
  "group_not_found",
  "location_not_found",
  "product_not_found",
  "sale_not_found",
  "category_not_found",
  "business_not_found",
]);

// Hints for "that can't happen in the current state" (409), e.g. approving a business twice.
const CONFLICT_HINTS = new Set(["status_conflict"]);

/**
 * Turns a Supabase/PostgREST error into an HttpError.
 *
 * The database functions raise friendly, user-facing messages, so those are
 * passed through as they are. Constraint errors get a generic message unless
 * the caller supplies a better one in `overrides`, keyed by Postgres error code.
 */
export function fromPostgrestError(
  error: PostgrestError,
  overrides: Partial<Record<string, string>> = {}
): HttpError {
  const override = overrides[error.code];
  const hint = error.hint ?? undefined;

  switch (error.code) {
    case "42501": // insufficient_privilege: RLS or require_permission()
      return new HttpError(403, override ?? error.message, hint ?? "forbidden");
    case "P0001": // raised by our functions, e.g. plan limits
      return new HttpError(
        hint?.startsWith("plan_limit") ? 402 : hint && CONFLICT_HINTS.has(hint) ? 409 : 400,
        override ?? error.message,
        hint,
      );
    case "22023": // invalid_parameter_value: our functions' validation errors
      return new HttpError(hint && NOT_FOUND_HINTS.has(hint) ? 404 : 400, override ?? error.message, hint);
    case "23505": // unique_violation
      return new HttpError(409, override ?? "That already exists.", "already_exists");
    case "23503": // foreign_key_violation
      return new HttpError(409, override ?? "This is still in use.", "in_use");
    case "23514": // check_violation
    case "22001": // string too long
      return new HttpError(400, override ?? "Some of the values are not allowed.", "invalid_value");
    case "PGRST116": // .single() found no row
      return new HttpError(404, override ?? "Not found.", "not_found");
    default:
      return new HttpError(500, "Something went wrong on our side. Try again in a minute.", "internal_error");
  }
}
