import { Router } from "express";
import { getMyOrganization, getPermissions, updateMyOrganization } from "../controllers/organization.controller.js";
import { loadContext, requireAuth, requirePermission } from "../middleware/auth.middleware.js";

// Businesses are created at sign-up (POST /api/auth/signup with organizationName).
export const organizationRoutes = Router();
organizationRoutes.use(requireAuth, loadContext);
organizationRoutes.get("/me", getMyOrganization);
organizationRoutes.patch("/me", requirePermission("settings.manage"), updateMyOrganization);

export const permissionRoutes = Router();
permissionRoutes.use(requireAuth);
permissionRoutes.get("/", getPermissions);
