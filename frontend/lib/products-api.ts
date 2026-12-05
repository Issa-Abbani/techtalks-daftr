import {
  filterProducts,
  findCategory,
  normalizeForSearch,
  sortByName,
  type Category,
  type CategoryFilter,
  type Product,
  type ProductDetails,
} from "@/lib/products";

/*
 * How the Products screen gets and changes its data, written the way a real API works:
 * the screen asks for one page of products at a time (10 per page), and saving or deleting
 * goes through here too.
 *
 * The backend has no products API yet, so createSampleProductsApi() keeps the shop's products
 * in memory (they reset when the page reloads). When the API exists, write a version of
 * ProductsApi that calls it; the screen won't need to change.
 */

/** How many products one page shows (and one request fetches). */
export const PAGE_SIZE = 10;

export type ProductQuery = {
  /** 1 for the first page. Pages past the end come back as the last page. */
  page: number;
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
  | { ok: true; product: Product; newCategory?: Category }
  /** Another product already has this name (the database refuses duplicates). */
  | { ok: false; error: "nameTaken" };

export type ProductsApi = {
  listProducts(query: ProductQuery): Promise<ProductPage>;
  listCategories(): Promise<Category[]>;
  /** Adds a product, or updates the one with `id`. Creates its category first if it's new. */
  saveProduct(details: ProductDetails, id?: string): Promise<SaveResult>;
  deleteProduct(id: string): Promise<void>;
  /** The page a product is on for this search and filter, or null if it doesn't match them. */
  pageOf(id: string, query: Omit<ProductQuery, "page">): Promise<number | null>;
};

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

/** The in-memory stand-in for the products API, starting from `seed`. */
export function createSampleProductsApi(seed: { products: Product[]; categories: Category[] }, lang: string): ProductsApi {
  let products = seed.products.map((product) => ({ ...product }));
  let categories = seed.categories.map((category) => ({ ...category }));
  let nextId = 1;

  return {
    async listProducts(query) {
      const result = pageOfProducts(products, query, lang);
      return { ...result, items: result.items.map((product) => ({ ...product })) };
    },

    async listCategories() {
      return sortByName(categories, lang).map((category) => ({ ...category }));
    },

    async saveProduct(details, id) {
      const name = normalizeForSearch(details.name);
      if (products.some((product) => product.id !== id && normalizeForSearch(product.name) === name)) {
        return { ok: false, error: "nameTaken" };
      }

      let categoryId: string;
      let newCategory: Category | undefined;
      if ("id" in details.category) {
        categoryId = details.category.id;
      } else {
        // Someone may have created the same category meanwhile: reuse it rather than add a twin.
        const existing = findCategory(categories, details.category.newName);
        if (existing) {
          categoryId = existing.id;
        } else {
          newCategory = { id: `category-${nextId++}`, name: details.category.newName };
          categories = [...categories, newCategory];
          categoryId = newCategory.id;
        }
      }

      const product: Product = {
        id: id ?? `product-${nextId++}`,
        name: details.name,
        categoryId,
        unit: details.unit,
        quantity: details.quantity,
        reorderLevel: details.reorderLevel,
        unitCost: details.unitCost,
        unitPrice: details.unitPrice,
      };
      products = id ? products.map((existing) => (existing.id === id ? product : existing)) : [...products, product];
      return { ok: true, product: { ...product }, newCategory: newCategory && { ...newCategory } };
    },

    async deleteProduct(id) {
      products = products.filter((product) => product.id !== id);
    },

    async pageOf(id, query) {
      const matching = sortByName(filterProducts(products, query.search, query.categoryId), lang);
      const index = matching.findIndex((product) => product.id === id);
      return index === -1 ? null : Math.floor(index / PAGE_SIZE) + 1;
    },
  };
}
