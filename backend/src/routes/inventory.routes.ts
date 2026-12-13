import { Router } from "express";
import {
  createBarcode,
  createCategoryHandler,
  createProduct,
  createStockAdjustment,
  deleteCategoriesHandler,
  deleteProduct,
  getCategories,
  getCategoryCounts,
  getProductById,
  getProductPage,
  getProducts,
  getStockChanges,
  renameCategoryHandler,
  updateProduct,
} from "../controllers/inventory.controller.js";
import { loadContext, requireAnyPermission, requireAuth, requirePermission } from "../middleware/auth.middleware.js";

// Cashiers (sales.create) and stock keepers (stock.adjust) need to see products too.
const canSeeProducts = requireAnyPermission(["products.view", "sales.create", "stock.adjust"]);
// Saving reads the product back, so editors must be able to see products as well.
const canEditProducts = [requirePermission("products.edit"), canSeeProducts];

export const inventoryRoutes = Router();
inventoryRoutes.use(requireAuth, loadContext);

// Read. The stock history comes before /:productId, which would otherwise take its path.
inventoryRoutes.get("/", canSeeProducts, getProducts);
inventoryRoutes.get("/stock-adjustments", canSeeProducts, getStockChanges);
inventoryRoutes.get("/:productId", canSeeProducts, getProductById);
inventoryRoutes.get("/:productId/page", canSeeProducts, getProductPage);

// Create and update. A quantity also needs stock.adjust and a cost needs the
// owner: the database checks both.
inventoryRoutes.post("/", ...canEditProducts, createProduct);
inventoryRoutes.put("/:productId", ...canEditProducts, updateProduct);

// Delete (archives). The database also requires products.delete to archive.
inventoryRoutes.delete("/:productId", ...canEditProducts, requirePermission("products.delete"), deleteProduct);

// Stock changes go through adjust_stock(), never straight to product_stock.
inventoryRoutes.post("/stock-adjustments", requirePermission("stock.adjust"), canSeeProducts, createStockAdjustment);

// The shop's own barcodes, for products that have none.
inventoryRoutes.post("/barcodes", ...canEditProducts, createBarcode);

export const categoryRoutes = Router();
categoryRoutes.use(requireAuth, loadContext);
categoryRoutes.get("/", canSeeProducts, getCategories);
categoryRoutes.get("/counts", canSeeProducts, getCategoryCounts);
// Adding, renaming and deleting categories. Products in a deleted category stay, without one.
categoryRoutes.post("/", ...canEditProducts, createCategoryHandler);
categoryRoutes.put("/:categoryId", ...canEditProducts, renameCategoryHandler);
categoryRoutes.delete("/", ...canEditProducts, deleteCategoriesHandler);
