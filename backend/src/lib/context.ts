/** The signed-in user's business, profile and permissions, from the my_context() database function. */
export interface RequestContext {
  organization: {
    id: string;
    name: string;
    slug: string;
    currency: "USD" | "LBP";
    /** Today's plan: the paid plan, or Starter once its paid-until date has passed. */
    plan: "starter" | "business" | "plus";
    /** The plan last paid for (or set by an admin), and the last day it's paid for (null: no end). */
    paidPlan: "starter" | "business" | "plus";
    paidUntil: string | null;
    createdAt: string;
    /** Only "approved" businesses can use the app; see the business-approval migration. */
    status: BusinessStatus;
    suspendedReason: string | null;
  };
  profile: {
    id: string;
    email: string;
    role: "owner" | "member";
    roleId: string | null;
    roleName: string | null;
  };
  permissions: Permission[];
}

export type BusinessStatus = "applying" | "pending" | "approved" | "declined" | "suspended";

/** Keep in step with supabase/migrations/*_permissions_seed.sql. */
export const PERMISSIONS = [
  "products.view",
  "products.edit",
  "products.delete",
  "stock.adjust",
  "sales.create",
  "sales.void",
  "reports.view",
  "members.manage",
  "settings.manage",
  "assistant.use",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
