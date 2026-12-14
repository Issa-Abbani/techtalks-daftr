import type { RequestHandler } from "express";
import { createUserClient, supabase } from "../config/supabase.js";
import type { Permission, RequestContext } from "../lib/context.js";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

/**
 * Checks the Bearer token and sets res.locals.user, res.locals.accessToken and
 * res.locals.db (a Supabase client acting as this user).
 */
export const requireAuth: RequestHandler = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ message: "Authentication required" });
    return;
  }

  const token = authHeader.slice(7);
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    res.status(401).json({ message: "Invalid or expired token" });
    return;
  }

  res.locals.user = data.user;
  res.locals.accessToken = token;
  res.locals.db = createUserClient(token);
  next();
};

/**
 * Loads the user's business, profile and permissions into res.locals.context, whatever
 * the business's status. Only for routes that must work before approval, such as
 * GET /api/organizations/me. Business routes use loadContext.
 */
export const loadContextAnyStatus: RequestHandler = async (_req, res, next) => {
  const { data, error } = await res.locals.db.rpc("my_context");
  if (error) throw fromPostgrestError(error);
  if (!data) {
    throw new HttpError(403, "Your account isn't linked to a business.", "no_organization");
  }
  res.locals.context = data as RequestContext;
  next();
};

/**
 * Like loadContextAnyStatus, but refuses a business that isn't approved with
 * 403 business_not_approved (details.status says why). The database refuses it too;
 * this gives the app a clear answer instead of empty lists.
 * Use after requireAuth on every route that works inside a business.
 */
export const loadContext: RequestHandler = async (req, res, next) => {
  await loadContextAnyStatus(req, res, () => undefined);
  const { status } = res.locals.context.organization;
  if (status !== "approved") {
    throw new HttpError(403, "This business isn't approved to use Daftr yet.", "business_not_approved", { status });
  }
  next();
};

/**
 * Lets the request through only if the user has `permission` (the owner has all).
 * The database checks again on every query; this gives a clear 403 up front.
 */
export function requirePermission(permission: Permission): RequestHandler {
  return (_req, res, next) => {
    if (!res.locals.context.permissions.includes(permission)) {
      throw new HttpError(403, "You don't have permission to do this.", "forbidden", { permission });
    }
    next();
  };
}

/** Lets the request through if the user has at least one of `permissions`. */
export function requireAnyPermission(permissions: Permission[]): RequestHandler {
  return (_req, res, next) => {
    if (!permissions.some((permission) => res.locals.context.permissions.includes(permission))) {
      throw new HttpError(403, "You don't have permission to do this.", "forbidden", { permissions });
    }
    next();
  };
}
