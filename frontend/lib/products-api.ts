import { ApiError, api } from "@/lib/api";
import { inStoreBarcode, inStoreNumber } from "@/lib/barcode";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import {
  NO_CATEGORY,
  filterProducts,
  findCategory,
  normalizeName,
  sortByName,
  type Category,
  type CategoryFilter,
  type Product,
  type ProductDetails,
} from "@/lib/products";
import { filterStockChanges, roundQuantity, type NewStockChange, type StockChange, type StockTypeFilter } from "@/lib/stock";

/*
 * How the Products screen gets and changes its data, written the way a real API works:
 * the screen asks for one page of products at a time (10 per page), and saving or deleting
 * goes through here too.
 *
 * createBackendProductsApi() calls the backend (/api/inventory and /api/categories), as the
 * signed-in user. createSampleProductsApi() keeps a sample shop's products in memory instead
 * (they reset when the page reloads), for sample builds and the browser tests; the Products,
 * Categories and Stock pages share one through sampleProductsApi(). productsApiFor() picks between them.
 * How each call maps to the database (supabase/migrations):
 *   listProducts   select from product (archived_at is null), joined to product_stock for the
 *                  quantity, ordered by name, .range() for the page, count: "exact" for the total
 *   listCategories select from category
 *   countByCategory select category_id, count(*) from product where archived_at is null
 *                  group by category_id (a null category_id counts under NO_CATEGORY)
 *   saveCategory   insert into category (org_id, name), or update category set name where id;
 *                  needs products.edit. A unique violation on category_org_name_key is
 *                  "categoryTaken"; an update that matches no row is "categoryNotFound".
 *   deleteCategories delete from category where id in (...); needs products.edit. Their
 *                  products stay, with category_id set to null by the foreign key (on delete set null).
 *   saveProduct    insert/update product (its category is always an existing one);
 *                  then adjust_stock(...) with type 'initial' for a new product's quantity, or
 *                  'adjustment' with the difference when an edit changes it. A unique violation
 *                  on product_org_name_active_key is "nameTaken", on product_org_sku_active_key
 *                  is "skuTaken", and a category deleted meanwhile (foreign key) "categoryGone".
 *   deleteProducts delete from product where id in (...) (needs products.delete)
 *   adjustStock    POST /api/inventory/stock-adjustments, the database's adjust_stock(): a
 *                  stock_movement row and the new quantity in product_stock (needs stock.adjust).
 *                  Stock may go below 0, like in the database. A product deleted meanwhile is
 *                  "productGone" (404 product_not_found).
 *   listStockChanges GET /api/inventory/stock-adjustments: the stock_history view (stock_movement
 *                  where type in ('initial', 'restock', 'adjustment', 'waste'), for products still
 *                  in the list), newest first, .range() for the page.
 *   newBarcode     the next number from a per-shop counter (a new sequence or table: the schema
 *                  has none yet), turned into a barcode with inStoreBarcode(). A counter, rather
 *                  than "the highest code + 1", so two phones adding products at once can't get
 *                  the same code.
 */

/** How many products one page shows (and one request fetches). */
export const PAGE_SIZE = 10;

export type ProductQuery = {
  /** 1 for the first page. Pages past the end come back as the last page. */
  page: number;
  /** Matches product names and barcodes. */
  search: string;
  categoryId: CategoryFilter;
};

export type ProductPage = {
  /** The products on this page: at most PAGE_SIZE, sorted by name. */
  items: Product[];
  /** How many products match the search and filter, across all pages. */
  total: number;
  /** The page these items are from (after any adjustment past the end). */
  page: number;
  pageCount: number;
};

export type SaveResult =
  | { ok: true; product: Product }
  /**
   * Another product already has this name or this barcode (the database refuses both), or
   * the picked category was deleted meanwhile.
   */
  | { ok: false; error: "nameTaken" | "skuTaken" | "categoryGone" };

export type StockQuery = {
  /** 1 for the first page. Pages past the end come back as the last page. */
  page: number;
  /** Matches product names and barcodes. */
  search: string;
  type: StockTypeFilter;
};

export type StockPage = {
  /** The changes on this page: at most PAGE_SIZE, newest first. */
  items: StockChange[];
  total: number;
  page: number;
  pageCount: number;
};

export type StockResult =
  | { ok: true; change: StockChange; product: Product }
  /** The product was deleted meanwhile. */
  | { ok: false; error: "productGone" };

export type CategoryResult =
  | { ok: true; category: Category }
  /** Another category already has this name (`existing`), or the category was deleted meanwhile. */
  | { ok: false; error: "categoryTaken"; existing: Category }
  | { ok: false; error: "categoryNotFound" };

export type ProductsApi = {
  listProducts(query: ProductQuery): Promise<ProductPage>;
  listCategories(): Promise<Category[]>;
  /** How many products each category has, by id; products without one count under NO_CATEGORY. */
  countByCategory(): Promise<Record<string, number>>;
  /** Adds a product, or updates the one with `id`. */
  saveProduct(details: ProductDetails, id?: string): Promise<SaveResult>;
  /** Deletes these products: one, or several picked together. */
  deleteProducts(ids: string[]): Promise<void>;
  /** Adds a category, or renames the one with `id`. `name` is already checked (validateCategoryName). */
  saveCategory(name: string, id?: string): Promise<CategoryResult>;
  /**
   * Deletes these categories: one, or several picked together. Their products stay, without a
   * category. Resolves to how many were deleted (fewer if some were already gone).
   */
  deleteCategories(ids: string[]): Promise<number>;
  /** The page a product is on for this search and filter, or null if it doesn't match them. */
  pageOf(id: string, query: Omit<ProductQuery, "page">): Promise<number | null>;
  /** A barcode for a product that has none: one of the shop's own (lib/barcode.ts), never handed out before. */
  newBarcode(): Promise<string>;
  /** Every product, by name, with what's in stock now: the Stock page's product list. */
  listAllProducts(): Promise<Product[]>;
  /** Records a delivery, waste or correction, and changes the product's stock by it. */
  adjustStock(change: NewStockChange): Promise<StockResult>;
  /** One page of the stock history, newest first. */
  listStockChanges(query: StockQuery): Promise<StockPage>;
};

/** One page of the stock history, worked out from the full list (also used for the first render). */
export function pageOfStockChanges(changes: StockChange[], products: Product[], query: StockQuery): StockPage {
  const matching = filterStockChanges(changes, products, query.search, query.type);
  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(query.page) || 1), pageCount);
  return { items: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: matching.length, page, pageCount };
}

/**
 * One page of products, worked out from a full list. Used by the in-memory API below,
 * and by the page's first render so the list shows before any request runs.
 */
export function pageOfProducts(products: Product[], query: ProductQuery, lang: string): ProductPage {
  const matching = sortByName(filterProducts(products, query.search, query.categoryId), lang);
  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(query.page) || 1), pageCount);
  return {
    items: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: matching.length,
    page,
    pageCount,
  };
}

/** What the in-memory API starts from: the sample shop. */
export type SampleShop = { products: Product[]; categories: Category[]; stockChanges?: StockChange[] };

/** The in-memory stand-in for the products API, starting from `seed`. */
export function createSampleProductsApi(seed: SampleShop, lang: string): ProductsApi {
  let products = seed.products.map((product) => ({ ...product }));
  let categories = seed.categories.map((category) => ({ ...category }));
  let stockChanges = (seed.stockChanges ?? []).map((change) => ({ ...change }));
  let nextId = 1;
  // The shop's own barcodes carry on from the highest one already used.
  let lastBarcode = Math.max(0, ...products.map((product) => (product.sku ? (inStoreNumber(product.sku) ?? 0) : 0)));

  return {
    async listProducts(query) {
      const result = pageOfProducts(products, query, lang);
      return { ...result, items: result.items.map((product) => ({ ...product })) };
    },

    async listCategories() {
      return sortByName(categories, lang).map((category) => ({ ...category }));
    },

    async countByCategory() {
      const counts: Record<string, number> = {};
      for (const product of products) {
        const key = product.categoryId ?? NO_CATEGORY;
        counts[key] = (counts[key] ?? 0) + 1;
      }
      return counts;
    },

    async saveProduct(details, id) {
      const others = products.filter((product) => product.id !== id);
      // The same checks as the database's unique indexes: names ignoring case and spacing,
      // barcodes exactly as stored.
      if (others.some((product) => normalizeName(product.name) === normalizeName(details.name))) {
        return { ok: false, error: "nameTaken" };
      }
      if (details.sku !== null && others.some((product) => product.sku === details.sku)) {
        return { ok: false, error: "skuTaken" };
      }

      if (!categories.some((category) => category.id === details.categoryId)) {
        return { ok: false, error: "categoryGone" };
      }

      const product: Product = {
        id: id ?? `product-${nextId++}`,
        name: details.name,
        sku: details.sku,
        categoryId: details.categoryId,
        unit: details.unit,
        quantity: details.quantity,
        reorderLevel: details.reorderLevel,
        unitCost: details.unitCost,
        unitPrice: details.unitPrice,
        expiresOn: details.expiresOn,
      };
      products = id ? products.map((existing) => (existing.id === id ? product : existing)) : [...products, product];
      return { ok: true, product: { ...product } };
    },

    async deleteProducts(ids) {
      const gone = new Set(ids);
      products = products.filter((product) => !gone.has(product.id));
      // Their history goes with them (stock_movement's foreign key: on delete cascade).
      stockChanges = stockChanges.filter((change) => !gone.has(change.productId));
    },

    async saveCategory(name, id) {
      // The database's unique index, plus accents: see validateCategoryName().
      const existing = findCategory(
        categories.filter((category) => category.id !== id),
        name
      );
      if (existing) return { ok: false, error: "categoryTaken", existing: { ...existing } };
      if (id && !categories.some((category) => category.id === id)) return { ok: false, error: "categoryNotFound" };

      const category: Category = { id: id ?? `category-${nextId++}`, name };
      categories = id ? categories.map((current) => (current.id === id ? category : current)) : [...categories, category];
      return { ok: true, category: { ...category } };
    },

    async deleteCategories(ids) {
      const gone = new Set(ids.filter((id) => categories.some((category) => category.id === id)));
      categories = categories.filter((category) => !gone.has(category.id));
      products = products.map((product) =>
        product.categoryId !== null && gone.has(product.categoryId) ? { ...product, categoryId: null } : product
      );
      return gone.size;
    },

    async pageOf(id, query) {
      const matching = sortByName(filterProducts(products, query.search, query.categoryId), lang);
      const index = matching.findIndex((product) => product.id === id);
      return index === -1 ? null : Math.floor(index / PAGE_SIZE) + 1;
    },

    async newBarcode() {
      lastBarcode += 1;
      return inStoreBarcode(lastBarcode);
    },

    async listAllProducts() {
      return sortByName(products, lang).map((product) => ({ ...product }));
    },

    async adjustStock(change) {
      const product = products.find((candidate) => candidate.id === change.productId);
      if (!product) return { ok: false, error: "productGone" };
      const updated = { ...product, quantity: roundQuantity(product.quantity + change.quantityDelta) };
      products = products.map((candidate) => (candidate.id === product.id ? updated : candidate));
      const recorded: StockChange = { ...change, id: `stock-new-${nextId++}`, at: new Date().toISOString() };
      stockChanges = [...stockChanges, recorded];
      return { ok: true, change: { ...recorded }, product: { ...updated } };
    },

    async listStockChanges(query) {
      const result = pageOfStockChanges(stockChanges, products, query);
      return { ...result, items: result.items.map((change) => ({ ...change })) };
    },
  };
}

// One in-memory shop per language, kept while the visitor moves between pages (not across reloads).
const sharedApis = new Map<string, ProductsApi>();

/**
 * The in-memory products API the screens share: the Products and Categories pages see the same
 * products and categories, so a change on one shows on the other. Starts from `seed` the first time.
 */
export function sampleProductsApi(seed: SampleShop, lang: string): ProductsApi {
  let api = sharedApis.get(lang);
  if (!api) {
    api = createSampleProductsApi(seed, lang);
    sharedApis.set(lang, api);
  }
  return api;
}

/* ---------- The real API: the backend's /api/inventory and /api/categories ---------- */

/** The products API on the backend, as the signed-in user. */
export function createBackendProductsApi(): ProductsApi {
  const filters = (query: Omit<ProductQuery, "page">) => ({
    pageSize: PAGE_SIZE,
    search: query.search.trim(),
    categoryId: query.categoryId,
  });

  return {
    listProducts: (query) => api<ProductPage>("/api/inventory", { query: { page: query.page, ...filters(query) } }),

    listCategories: () => api<Category[]>("/api/categories"),

    countByCategory: () => api<Record<string, number>>("/api/categories/counts"),

    async saveProduct(details, id) {
      const body = {
        name: details.name,
        sku: details.sku,
        category: { id: details.categoryId },
        unit: details.unit,
        quantity: details.quantity,
        reorderLevel: details.reorderLevel,
        // Only the owner sends a cost; for anyone else the product keeps the one it has.
        ...(details.unitCost === null ? {} : { unitCost: details.unitCost }),
        unitPrice: details.unitPrice,
        expiresOn: details.expiresOn,
      };
      try {
        const { product } = await api<{ product: Product }>(id ? `/api/inventory/${id}` : "/api/inventory", {
          method: id ? "PUT" : "POST",
          body,
        });
        return { ok: true, product };
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.code === "name_taken") return { ok: false, error: "nameTaken" };
          if (error.code === "sku_taken") return { ok: false, error: "skuTaken" };
          if (error.code === "category_not_found") return { ok: false, error: "categoryGone" };
        }
        throw error;
      }
    },

    async deleteProducts(ids) {
      await Promise.all(
        ids.map((id) =>
          api(`/api/inventory/${id}`, { method: "DELETE" }).catch((error) => {
            // Already deleted (on another phone): that's what was wanted.
            if (!(error instanceof ApiError && error.status === 404)) throw error;
          })
        )
      );
    },

    async saveCategory(name, id) {
      try {
        const category = await api<Category>(id ? `/api/categories/${id}` : "/api/categories", {
          method: id ? "PUT" : "POST",
          body: { name },
        });
        return { ok: true, category };
      } catch (error) {
        if (error instanceof ApiError) {
          const existing = (error.details as { existing?: Category } | undefined)?.existing;
          if (error.code === "category_taken" && existing) return { ok: false, error: "categoryTaken", existing };
          if (error.code === "category_not_found") return { ok: false, error: "categoryNotFound" };
        }
        throw error;
      }
    },

    async deleteCategories(ids) {
      const { deleted } = await api<{ deleted: number }>("/api/categories", { method: "DELETE", body: { ids } });
      return deleted;
    },

    async pageOf(id, query) {
      const { page } = await api<{ page: number | null }>(`/api/inventory/${id}/page`, { query: filters(query) });
      return page;
    },

    async listAllProducts() {
      // The largest page the backend gives, until the last one.
      const products: Product[] = [];
      for (let page = 1; ; page++) {
        const result = await api<ProductPage>("/api/inventory", { query: { page, pageSize: 100 } });
        products.push(...result.items);
        if (result.page >= result.pageCount) return products;
      }
    },

    async adjustStock(change) {
      try {
        const product = await api<Product>("/api/inventory/stock-adjustments", {
          method: "POST",
          body: { ...change, reason: change.reason ?? undefined },
        });
        // The backend answers with the product; the change itself shows when the history is fetched again.
        return { ok: true, change: { ...change, id: "", at: new Date().toISOString() }, product };
      } catch (error) {
        // The backend says 400 product_not_found: the product was deleted meanwhile.
        if (error instanceof ApiError && error.code === "product_not_found") return { ok: false, error: "productGone" };
        throw error;
      }
    },

    listStockChanges: (query) =>
      api<StockPage>("/api/inventory/stock-adjustments", {
        query: { page: query.page, pageSize: PAGE_SIZE, search: query.search.trim(), type: query.type },
      }),

    async newBarcode() {
      const { barcode } = await api<{ barcode: string }>("/api/inventory/barcodes", { method: "POST" });
      return barcode;
    },
  };
}

let backendApi: ProductsApi | null = null;

/**
 * The products API the screens use: the backend, or the in-memory sample shop in a sample build
 * (lib/data-source.ts). `seed` and `lang` are only used by the sample shop.
 */
export function productsApiFor(seed: SampleShop, lang: string): ProductsApi {
  if (USE_SAMPLE_DATA) return sampleProductsApi(seed, lang);
  backendApi ??= createBackendProductsApi();
  return backendApi;
}

/** A page with nothing on it yet: what the screens show until the first answer arrives. */
export const EMPTY_PRODUCT_PAGE: ProductPage = { items: [], total: 0, page: 1, pageCount: 1 };
export const EMPTY_STOCK_PAGE: StockPage = { items: [], total: 0, page: 1, pageCount: 1 };
