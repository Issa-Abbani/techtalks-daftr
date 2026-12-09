
import { Router, type RequestHandler } from "express";
import type { Permission } from "../lib/context.js";
import { HttpError } from "../lib/http-error.js";
import {
  loadContext,
  requireAuth,
  requirePermission,
} from "../middleware/auth.middleware.js";

import {
  adjustStock,
  addProduct,
  getProducts,
  getProductById,
  updateProduct,
  deleteProduct,
} from "../controllers/inventory.controller.js";

const router = Router();

const requireAnyPermission = (...permissions: Permission[]): RequestHandler =>
  (_req, res, next) => {
    if (permissions.some((permission) => res.locals.context.permissions.includes(permission))) {
      return next();
    }

    return next(
      new HttpError(
        403,
        "You don't have permission to perform this action.",
        "forbidden",
        { permissions }
      )
    );
  };

const canReadInventory = requireAnyPermission(
  "products.view",
  "sales.create",
  "stock.adjust"
);
const canEditProducts = [
  requirePermission("products.edit"),
  canReadInventory,
];

router.use(requireAuth, loadContext);

// Create
router.post("/", ...canEditProducts, addProduct);

// Read
router.get("/", canReadInventory, getProducts);
router.get("/:id", canReadInventory, getProductById);

// Stock is written through adjust_stock(), never directly to product_stock.
router.post(
  "/stock-adjustments",
  requirePermission("stock.adjust"),
  adjustStock
);

// Update
router.patch("/:id", ...canEditProducts, updateProduct);

// Delete (archive)
router.delete(
  "/:id",
  requirePermission("products.edit"),
  canReadInventory,
  requirePermission("products.delete"),
  deleteProduct
);

export default router;
