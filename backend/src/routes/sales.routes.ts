import { Router } from "express";
import {
  cancelSale,
  createSale,
  getSaleById,
  getSaleDays,
  getSalePage,
  getSales,
  updateSale,
} from "../controllers/sales.controller.js";
import { loadContext, requireAnyPermission, requireAuth, requirePermission } from "../middleware/auth.middleware.js";

// Who sees which sales is decided by the database: reports.view and sales.void
// see all of them, a cashier (sales.create) only their own.
const canSeeSales = requireAnyPermission(["sales.create", "sales.void", "reports.view"]);

export const saleRoutes = Router();
saleRoutes.use(requireAuth, loadContext);
saleRoutes.get("/", canSeeSales, getSales);
saleRoutes.get("/days", canSeeSales, getSaleDays);
saleRoutes.get("/:saleId", canSeeSales, getSaleById);
saleRoutes.get("/:saleId/page", canSeeSales, getSalePage);
saleRoutes.post("/", requirePermission("sales.create"), createSale);
// Editing cancels the sale and records a new one, so it needs both.
saleRoutes.put("/:saleId", requirePermission("sales.void"), requirePermission("sales.create"), updateSale);
saleRoutes.delete("/:saleId", requirePermission("sales.void"), cancelSale);
