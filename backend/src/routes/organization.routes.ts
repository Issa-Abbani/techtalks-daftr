import { Router } from "express";
import { getMyOrganization, getMyPayments, getPermissions, updateMyOrganization, updateMyProfile } from "../controllers/organization.controller.js";
import { loadContext, loadContextAnyStatus, requireAuth, requirePermission } from "../middleware/auth.middleware.js";

// Businesses are created at sign-up (POST /api/auth/signup with organizationName).
export const organizationRoutes = Router();
organizationRoutes.use(requireAuth);
// Works before approval too, so the app can see the business's status and send people to /apply.
organizationRoutes.get("/me", loadContextAnyStatus, getMyOrganization);
organizationRoutes.get("/me/payments", loadContext, getMyPayments);
organizationRoutes.patch("/me", loadContext, requirePermission("settings.manage"), updateMyOrganization);
organizationRoutes.patch("/me/profile", loadContext, updateMyProfile);

export const permissionRoutes = Router();
permissionRoutes.use(requireAuth);
permissionRoutes.get("/", getPermissions);
