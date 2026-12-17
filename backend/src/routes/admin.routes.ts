import { Router } from "express";
import {
  addPayment,
  getAdminMe,
  getBusinessById,
  getBusinesses,
  getExpiring,
  postBusiness,
  setAssistant,
  setPlan,
  statusAction,
  voidPaymentById,
} from "../controllers/admin.controller.js";
import { requirePlatformAdmin } from "../middleware/admin.middleware.js";
import { requireAuth } from "../middleware/auth.middleware.js";

// The God dashboard. Every route needs a platform admin; anyone else gets 404.
export const adminRoutes = Router();
adminRoutes.use(requireAuth, requirePlatformAdmin);
adminRoutes.get("/me", getAdminMe);
adminRoutes.get("/businesses", getBusinesses);
adminRoutes.post("/businesses", postBusiness);
adminRoutes.get("/businesses/:businessId", getBusinessById);
adminRoutes.post("/businesses/:businessId/approve", statusAction("approve"));
adminRoutes.post("/businesses/:businessId/decline", statusAction("decline"));
adminRoutes.post("/businesses/:businessId/suspend", statusAction("suspend"));
adminRoutes.post("/businesses/:businessId/unsuspend", statusAction("unsuspend"));
adminRoutes.patch("/businesses/:businessId/plan", setPlan);
adminRoutes.post("/businesses/:businessId/payments", addPayment);
adminRoutes.post("/businesses/:businessId/payments/:paymentId/void", voidPaymentById);
adminRoutes.get("/expiring", getExpiring);
adminRoutes.patch("/businesses/:businessId/assistant", setAssistant);
