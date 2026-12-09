import type { Request, Response, NextFunction } from "express";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { fromPostgrestError, HttpError } from "../lib/http-error.js";

// --------------------------------------
// Validation
// --------------------------------------

const moneySchema = z
  .number()
  .finite()
  .nonnegative()
  .max(999_999_999_999.99)
  .refine((value) => Number(value.toFixed(2)) === value);

const quantitySchema = z
  .number()
  .finite()
  .nonnegative()
  .max(999_999_999.999)
  .refine((value) => Number(value.toFixed(3)) === value);

const productSchema = z.object({
  category_id: z.string().uuid().nullable().optional(),
  sku: z.string().trim().min(1).max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  unit: z.string().trim().min(1).max(20).default("pcs"),
  reorder_level: quantitySchema.nullable().optional(),
  cost_price: moneySchema.default(0),
  sell_price: moneySchema.default(0),
  expires_at: z.iso.date().nullable().optional(),
});

const updateProductSchema = productSchema.partial();
const uuidSchema = z.string().uuid();

const stockAdjustmentSchema = z
  .object({
    product_id: uuidSchema,
    location_id: uuidSchema,
    type: z.enum(["initial", "restock", "adjustment", "waste"]),
    quantity_delta: z
      .number()
      .finite()
      .min(-999_999_999.999)
      .max(999_999_999.999)
      .refine((value) => Number(value.toFixed(3)) === value)
      .refine((value) => value !== 0),
    reason: z.string().trim().max(300).nullable().optional(),
  })
  .superRefine(({ type, quantity_delta }, context) => {
    if ((type === "initial" || type === "restock") && quantity_delta < 0) {
      context.addIssue({
        code: "custom",
        path: ["quantity_delta"],
        message: "Initial stock and restocks must be positive.",
      });
    }

    if (type === "waste" && quantity_delta > 0) {
      context.addIssue({
        code: "custom",
        path: ["quantity_delta"],
        message: "Waste quantities must be negative.",
      });
    }
  });

// --------------------------------------
// Helpers
// --------------------------------------

const getSupabase = (res: Response) => res.locals.db;

const getProductId = (rawId: unknown, res: Response): string | null => {
  const validation = uuidSchema.safeParse(rawId);

  if (!validation.success) {
    res.status(400).json({ message: "Invalid product ID." });
    return null;
  }

  return validation.data;
};

const handleDatabaseError = (error: PostgrestError, next: NextFunction) => {
  if (error.code === "23505") {
    return next(
      new HttpError(
        409,
        "A product with this name or SKU already exists.",
        "already_exists"
      )
    );
  }

  if (error.code === "23503") {
    return next(
      new HttpError(
        400,
        "Invalid category or referenced resource.",
        "invalid_reference"
      )
    );
  }

  return next(fromPostgrestError(error));
};

// --------------------------------------
// POST /api/inventory
// Add product
// --------------------------------------

export const addProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const validation = productSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: "Invalid product data.",
        errors: validation.error.flatten(),
      });
    }

    const { data, error } = await getSupabase(res)
      .from("product")
      .insert({
        ...validation.data,
        org_id: res.locals.context.organization.id,
      })
      .select()
      .single();

    if (error) return handleDatabaseError(error, next);

    return res.status(201).json({
      message: "Product added successfully.",
      product: data,
    });
  } catch (error) {
    next(error);
  }
};

// --------------------------------------
// GET /api/inventory
// Get active products
// --------------------------------------

export const getProducts = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const searchValidation = z
      .string()
      .trim()
      .max(200)
      .safeParse(req.query.search ?? "");
    if (!searchValidation.success) {
      return res.status(400).json({ message: "Invalid search query." });
    }
    const search = searchValidation.data;

    const categoryValidation =
      req.query.categoryId === undefined
        ? undefined
        : uuidSchema.safeParse(req.query.categoryId);
    if (categoryValidation && !categoryValidation.success) {
      return res.status(400).json({ message: "Invalid category ID." });
    }
    const categoryId = categoryValidation?.success
      ? categoryValidation.data
      : undefined;

    const pageValidation = z.coerce.number().int().positive().safeParse(
      req.query.page ?? 1
    );
    if (!pageValidation.success) {
      return res.status(400).json({
        message: "Page must be a positive integer.",
      });
    }

    const page = pageValidation.data;
    const pageSize = 10;
    const offset = (page - 1) * pageSize;
    const rangeEnd = offset + pageSize - 1;
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(rangeEnd)) {
      return res.status(400).json({
        message: "Page is too large.",
      });
    }

    let query = getSupabase(res)
      .from("product")
      .select("*", { count: "exact" })
      .is("archived_at", null)
      .order("created_at", { ascending: false });

    if (search) query = query.ilike("name", `%${search}%`);
    if (categoryId) query = query.eq("category_id", categoryId);

    const { data, error, count } = await query.range(offset, rangeEnd);

    if (error) return handleDatabaseError(error, next);

    const products = data ?? [];
    const totalProducts = count ?? 0;
    const totalPages = Math.ceil(totalProducts / pageSize);

    if (products.length === 0) {
      return res.status(200).json({
        products: [],
        pagination: {
          currentPage: page,
          pageSize,
          totalProducts,
          totalPages,
          hasNextPage: false,
          hasPreviousPage: page > 1,
        },
      });
    }

    const productIds = products.map((product) => product.id);
    const categoryIds = [
      ...new Set(
        products
          .map((product) => product.category_id)
          .filter((id): id is string => id !== null)
      ),
    ];

    const { data: stock, error: stockError } = await getSupabase(res)
      .from("product_stock")
      .select("product_id, location_id, quantity_on_hand, updated_at")
      .in("product_id", productIds);

    if (stockError) return handleDatabaseError(stockError, next);

    let categories: { id: string; name: string }[] = [];
    if (categoryIds.length > 0) {
      const { data: categoryData, error: categoryError } = await getSupabase(res)
        .from("category")
        .select("id, name")
        .in("id", categoryIds);

      if (categoryError) return handleDatabaseError(categoryError, next);
      categories = categoryData ?? [];
    }

    const inventory = products.map((product) => ({
      ...product,
      category:
        categories.find((category) => category.id === product.category_id) ??
        null,
      stock: (stock ?? []).filter((item) => item.product_id === product.id),
    }));

    return res.status(200).json({
      products: inventory,
      pagination: {
        currentPage: page,
        pageSize,
        totalProducts,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    });
  } catch (error) {
    next(error);
  }
};

// --------------------------------------
// GET /api/inventory/:id
// Get one product
// --------------------------------------

export const getProductById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getProductId(req.params.id, res);
    if (!id) return;

    const { data: product, error } = await getSupabase(res)
      .from("product")
      .select("*")
      .eq("id", id)
      .is("archived_at", null)
      .maybeSingle();

    if (error) return handleDatabaseError(error, next);
    if (!product) {
      return res.status(404).json({ message: "Product not found." });
    }

    const { data: stock, error: stockError } = await getSupabase(res)
      .from("product_stock")
      .select("location_id, quantity_on_hand, updated_at")
      .eq("product_id", id);

    if (stockError) return handleDatabaseError(stockError, next);

    let category = null;
    if (product.category_id) {
      const { data, error: categoryError } = await getSupabase(res)
        .from("category")
        .select("id, name")
        .eq("id", product.category_id)
        .maybeSingle();

      if (categoryError) return handleDatabaseError(categoryError, next);
      category = data;
    }

    return res.status(200).json({
      product: {
        ...product,
        category,
        stock: stock ?? [],
      },
    });
  } catch (error) {
    next(error);
  }
};

// --------------------------------------
// PATCH /api/inventory/:id
// Update product
// --------------------------------------

export const updateProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const validation = updateProductSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: "Invalid product data.",
        errors: validation.error.flatten(),
      });
    }

    if (Object.keys(validation.data).length === 0) {
      return res.status(400).json({
        message: "Provide at least one field to update.",
      });
    }

    const id = getProductId(req.params.id, res);
    if (!id) return;

    const { data, error } = await getSupabase(res)
      .from("product")
      .update(validation.data)
      .eq("id", id)
      .is("archived_at", null)
      .select()
      .maybeSingle();

    if (error) return handleDatabaseError(error, next);
    if (!data) {
      return res.status(404).json({ message: "Product not found." });
    }

    return res.status(200).json({
      message: "Product updated successfully.",
      product: data,
    });
  } catch (error) {
    next(error);
  }
};

// --------------------------------------
// POST /api/inventory/stock-adjustments
// Adjust stock through the database function
// --------------------------------------

export const adjustStock = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const validation = stockAdjustmentSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: "Invalid stock adjustment.",
        errors: validation.error.flatten(),
      });
    }

    const { product_id, location_id, type, quantity_delta, reason } =
      validation.data;
    const { error } = await getSupabase(res).rpc("adjust_stock", {
      p_location_id: location_id,
      p_product_id: product_id,
      p_type: type,
      p_quantity_delta: quantity_delta,
      p_reason: reason ?? null,
    });

    if (error) return handleDatabaseError(error, next);

    return res.status(200).json({
      message: "Stock adjusted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// --------------------------------------
// DELETE /api/inventory/:id
// Archive product
// --------------------------------------

export const deleteProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getProductId(req.params.id, res);
    if (!id) return;

    const { data, error } = await getSupabase(res)
      .from("product")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id)
      .is("archived_at", null)
      .select("id, name, archived_at")
      .maybeSingle();

    if (error) return handleDatabaseError(error, next);
    if (!data) {
      return res.status(404).json({
        message: "Product not found or already archived.",
      });
    }

    return res.status(200).json({
      message: "Product archived successfully.",
      product: data,
    });
  } catch (error) {
    next(error);
  }
};
