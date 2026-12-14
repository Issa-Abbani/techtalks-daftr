import { ApiError, api } from "@/lib/api";
import { inStoreBarcode, inStoreNumber } from "@/lib/barcode";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import {
  NO_CATEGORY,
  filterProducts,
  findCategory,
  normalizeName,
  sortByName,
  needsAttention,
  suggestedPrice,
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
 *   updateProducts PUT /api/inventory/:id for each product, sending its other fields as they are
 *                  (needs products.edit). Better: one endpoint for all of them in one transaction.
 *                  The backend saves a product only with a category, so one without is left alone.
 *   deleteProducts the backend archives them (needs products.delete): archived_at is set, so
 *                  sales keep pointing at them.
 *   undoDelete     the backend has no endpoints for this yet, so its deletes ask first. It needs
 *                  POST /api/inventory/restore { ids } (clear archived_at again; products.delete),
 *                  and one that inserts categories again and gives them their products back.
 *   adjustStock    POST /api/inventory/stock-adjustments, the database's adjust_stock(): a
 *                  stock_movement row and the new quantity in product_stock (needs stock.adjust).
 *                  Stock may go below 0, like in the database. A product deleted meanwhile is
 *                  "productGone" (404 product_not_found).
 *   listStockChanges GET /api/inventory/stock-adjustments: the stock_history view (stock_movement
 *                  where type in ('initial', 'restock', 'adjustment', 'waste'), for products still
 *                  in the list), newest first, .range() for the page. It can't filter by product,
 *                  so one product's changes are picked out of a search for it.
 *   suggestPrice   worked out here from listAllProducts (suggestedPrice).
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
  /** Today's date ("2026-12-04") to get only the products that need attention on it (needsAttention). */
  attentionOn?: string;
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
  /** Only this product's changes, for its own page. */
  productId?: string;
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

/** New values for some of a product's fields; the rest stay as they are. */
export type ProductPatch = { id: string; unitPrice?: number; categoryId?: string };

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
  /**
   * Changes only the given fields of products, one or several at once: a price, a category.
   * Resolves to how many were changed (fewer if some were deleted meanwhile).
   */
  updateProducts(changes: ProductPatch[]): Promise<number>;
  /** Deletes these products: one, or several picked together. */
  deleteProducts(ids: string[]): Promise<void>;
  /** Undoing deletes. Null when that isn't possible: the screens then ask before every delete. */
  undoDelete: {
    /** Brings deleted products back as they were, with their stock history. */
    products(ids: string[]): Promise<void>;
    /** Brings deleted categories back, with the products they had. */
    categories(ids: string[]): Promise<void>;
  } | null;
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
  /** A price for this cost at the shop's usual margin, or null without enough products to go by (suggestedPrice). */
  suggestPrice(categoryId: string, unitCost: number): Promise<number | null>;
  /**
   * Runs `listener` after products are added, changed, deleted or restocked through this API, for
   * numbers shown elsewhere on the screen (the navbar's). Returns the function that stops it.
   */
  onStockChange(listener: () => void): () => void;
  /** Every product, by name, with what's in stock now: the Stock page's product list. */
  listAllProducts(): Promise<Product[]>;
  /** Records a delivery, waste or correction, and changes the product's stock by it. */
  adjustStock(change: NewStockChange): Promise<StockResult>;
  /** One page of the stock history, newest first. */
  listStockChanges(query: StockQuery): Promise<StockPage>;
};

/** One page of the stock history, worked out from the full list (also used for the first render). */
export function pageOfStockChanges(changes: StockChange[], products: Product[], query: StockQuery): StockPage {
  const matching = filterStockChanges(changes, products, query.search, query.type).filter(
    (change) => !query.productId || change.productId === query.productId
  );
  return pageFrom(matching, query.page);
}

/** One page of a full list. A page past the end comes back as the last page. */
function pageFrom<T>(all: T[], wanted: number) {
  const pageCount = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(wanted) || 1), pageCount);
  return { items: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: all.length, page, pageCount };
}

/**
 * One page of products, worked out from a full list. Used by the in-memory API below,
 * and by the page's first render so the list shows before any request runs.
 */
export function pageOfProducts(products: Product[], query: ProductQuery, lang: string): ProductPage {
  return pageFrom(sortByName(matchingProducts(products, query), lang), query.page);
}

/** The products a query is for. */
function matchingProducts(products: Product[], { search, categoryId, attentionOn }: Omit<ProductQuery, "page">) {
  const found = filterProducts(products, search, categoryId);
  return attentionOn ? found.filter((product) => needsAttention(product, attentionOn)) : found;
}

/** The page a product is on in a full list, or null if it isn't there. */
function pageWith(products: Product[], id: string) {
  const index = products.findIndex((product) => product.id === id);
  return index === -1 ? null : Math.floor(index / PAGE_SIZE) + 1;
}

/** What the in-memory API starts from: the sample shop. */
export type SampleShop = { products: Product[]; categories: Category[]; stockChanges?: StockChange[] };

/** The in-memory stand-in for the products API, starting from `seed`. */
export function createSampleProductsApi(seed: SampleShop, lang: string): ProductsApi {
  let products = seed.products.map((product) => ({ ...product }));
  let categories = seed.categories.map((category) => ({ ...category }));
  let stockChanges = (seed.stockChanges ?? []).map((change) => ({ ...change }));
  let nextId = 1;
  // What was deleted, kept so a delete can be undone.
  const deletedProducts = new Map<string, { product: Product; changes: StockChange[] }>();
  const deletedCategories = new Map<string, { category: Category; productIds: string[] }>();
  const listeners = new Set<() => void>();
  const stockChanged = () => listeners.forEach((listener) => listener());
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
      stockChanged();
      return { ok: true, product: { ...product } };
    },

    async updateProducts(changes) {
      const byId = new Map(changes.map(({ id, ...fields }) => [id, fields]));
      let changed = 0;
      products = products.map((product) => {
        const fields = byId.get(product.id);
        if (!fields) return product;
        changed += 1;
        return { ...product, ...fields };
      });
      return changed;
    },

    async deleteProducts(ids) {
      const gone = new Set(ids);
      for (const product of products) {
        if (gone.has(product.id)) {
          deletedProducts.set(product.id, { product, changes: stockChanges.filter((change) => change.productId === product.id) });
        }
      }
      products = products.filter((product) => !gone.has(product.id));
      // Their history goes with them (stock_movement's foreign key: on delete cascade).
      stockChanges = stockChanges.filter((change) => !gone.has(change.productId));
      stockChanged();
    },

    undoDelete: {
      async products(ids) {
        for (const id of ids) {
          const deleted = deletedProducts.get(id);
          if (!deleted || products.some((product) => product.id === id)) continue;
          products = [...products, deleted.product];
          stockChanges = [...stockChanges, ...deleted.changes];
          deletedProducts.delete(id);
        }
        stockChanged();
      },

      async categories(ids) {
        for (const id of ids) {
          const deleted = deletedCategories.get(id);
          if (!deleted || categories.some((category) => category.id === id)) continue;
          categories = [...categories, deleted.category];
          const had = new Set(deleted.productIds);
          // Only products still without a category go back: one moved elsewhere meanwhile stays there.
          products = products.map((product) =>
            had.has(product.id) && product.categoryId === null ? { ...product, categoryId: id } : product
          );
          deletedCategories.delete(id);
        }
      },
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
      for (const category of categories) {
        if (gone.has(category.id)) {
          deletedCategories.set(category.id, {
            category,
            productIds: products.filter((product) => product.categoryId === category.id).map((product) => product.id),
          });
        }
      }
      categories = categories.filter((category) => !gone.has(category.id));
      products = products.map((product) =>
        product.categoryId !== null && gone.has(product.categoryId) ? { ...product, categoryId: null } : product
      );
      return gone.size;
    },

    async pageOf(id, query) {
      return pageWith(sortByName(matchingProducts(products, query), lang), id);
    },

    async newBarcode() {
      lastBarcode += 1;
      return inStoreBarcode(lastBarcode);
    },

    onStockChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async suggestPrice(categoryId, unitCost) {
      return suggestedPrice(products, categoryId, unitCost);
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
      stockChanged();
      return { ok: true, change: { ...recorded }, product: { ...updated } };
    },

    async listStockChanges(query) {
      const result = pageOfStockChanges(stockChanges, products, query);
      return { ...result, items: result.items.map((change) => ({ ...change })) };
    },
  };
}

/** How many came in with the product's last delivery, or null if it never had one. */
export async function lastDelivery(api: ProductsApi, productId: string) {
  const { items } = await api.listStockChanges({ page: 1, search: "", type: "restock", productId });
  return items[0]?.quantityDelta ?? null;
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

const stockListeners = new Set<() => void>();
// The whole product list, kept for suggested prices until something changes.
let knownProducts: Promise<Product[]> | null = null;

/** Tells the screens that stock or products changed on the backend (a sale changes stock too). */
export function backendStockChanged() {
  knownProducts = null;
  stockListeners.forEach((listener) => listener());
}

/** Every page of a backend list, put together. The backend gives at most 100 per request. */
async function everyPage<T>(path: string, query: Record<string, string> = {}): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const result = await api<{ items: T[]; page: number; pageCount: number }>(path, { query: { ...query, page, pageSize: 100 } });
    items.push(...result.items);
    if (result.page >= result.pageCount) return items;
  }
}

/** The products API on the backend, as the signed-in user. */
export function createBackendProductsApi(): ProductsApi {
  const listAllProducts = () => everyPage<Product>("/api/inventory");
  const filters = (query: Omit<ProductQuery, "page">) => ({
    pageSize: PAGE_SIZE,
    search: query.search.trim(),
    categoryId: query.categoryId,
  });

  return {
    async listProducts(query) {
      // The backend doesn't know "needs attention", so those are picked out here.
      if (query.attentionOn) return pageFrom(matchingProducts(await listAllProducts(), query), query.page);
      return api<ProductPage>("/api/inventory", { query: { page: query.page, ...filters(query) } });
    },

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
        backendStockChanged();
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

    async updateProducts(changes) {
      const results = await Promise.all(
        changes.map(async ({ id, ...fields }) => {
          try {
            // As it is now: the backend takes a whole product. Without a quantity, stock stays as it is.
            const { name, sku, categoryId, unit, reorderLevel, unitPrice, expiresOn } = {
              ...(await api<Product>(`/api/inventory/${id}`)),
              ...fields,
            };
            if (!categoryId) return false;
            await api(`/api/inventory/${id}`, {
              method: "PUT",
              body: { name, sku, category: { id: categoryId }, unit, reorderLevel, unitPrice, expiresOn },
            });
            return true;
          } catch (error) {
            if (error instanceof ApiError && error.status === 404) return false; // deleted meanwhile
            throw error;
          }
        })
      );
      backendStockChanged();
      return results.filter(Boolean).length;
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
      backendStockChanged();
    },

    undoDelete: null,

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
      if (query.attentionOn) return pageWith(matchingProducts(await listAllProducts(), query), id);
      const { page } = await api<{ page: number | null }>(`/api/inventory/${id}/page`, { query: filters(query) });
      return page;
    },

    listAllProducts,

    async suggestPrice(categoryId, unitCost) {
      // Only a help: when the products can't be loaded, there's just no suggestion.
      knownProducts ??= listAllProducts().catch(() => {
        knownProducts = null;
        return [];
      });
      return suggestedPrice(await knownProducts, categoryId, unitCost);
    },

    onStockChange(listener) {
      stockListeners.add(listener);
      return () => stockListeners.delete(listener);
    },

    async adjustStock(change) {
      try {
        const product = await api<Product>("/api/inventory/stock-adjustments", {
          method: "POST",
          body: { ...change, reason: change.reason ?? undefined },
        });
        backendStockChanged();
        // The backend answers with the product; the change itself shows when the history is fetched again.
        return { ok: true, change: { ...change, id: "", at: new Date().toISOString() }, product };
      } catch (error) {
        // The backend says 400 product_not_found: the product was deleted meanwhile.
        if (error instanceof ApiError && error.code === "product_not_found") return { ok: false, error: "productGone" };
        throw error;
      }
    },

    async listStockChanges(query) {
      const path = "/api/inventory/stock-adjustments";
      if (query.productId) {
        // The history can be searched by name or barcode, but not asked for one product.
        const { name, sku } = await api<Product>(`/api/inventory/${query.productId}`);
        const found = await everyPage<StockChange>(path, { search: sku ?? name, type: query.type });
        return pageFrom(found.filter((change) => change.productId === query.productId), query.page);
      }
      return api<StockPage>(path, {
        query: { page: query.page, pageSize: PAGE_SIZE, search: query.search.trim(), type: query.type },
      });
    },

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
