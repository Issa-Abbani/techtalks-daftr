import { Router } from "express";
import { getStatus, postCancel, postConfirm, postMessage } from "../controllers/assistant.controller.js";
import { loadContext, requireAuth, requirePermission } from "../middleware/auth.middleware.js";

// The AI assistant: approved businesses only (loadContext), and people with assistant.use.
// Availability (API key, plan, the business's switch) and usage limits are checked per request.
export const assistantRoutes = Router();
assistantRoutes.use(requireAuth, loadContext);
assistantRoutes.get("/status", getStatus);
assistantRoutes.post("/messages", requirePermission("assistant.use"), postMessage);
assistantRoutes.post("/proposals/:proposalId/confirm", requirePermission("assistant.use"), postConfirm);
assistantRoutes.post("/proposals/:proposalId/cancel", requirePermission("assistant.use"), postCancel);
