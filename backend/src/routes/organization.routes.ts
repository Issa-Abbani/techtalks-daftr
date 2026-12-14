import { Router } from "express";
import { getMyOrganization, getPermissions, updateMyOrganization } from "../controllers/organization.controller.js";
import { loadContext, loadContextAnyStatus, requireAuth, requirePermission } from "../middleware/auth.middleware.js";

// Businesses are created at sign-up (POST /api/auth/signup with organizationName).
export const organizationRoutes = Router();
organizationRoutes.use(requireAuth);
// Works before approval too, so the app can see the business's status and send people to /apply.
organizationRoutes.get("/me", loadContextAnyStatus, getMyOrganization);
organizationRoutes.patch("/me", loadContext, requirePermission("settings.manage"), updateMyOrganization);

export const permissionRoutes = Router();
permissionRoutes.use(requireAuth);
permissionRoutes.get("/", getPermissions);
