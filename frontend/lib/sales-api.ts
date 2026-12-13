import { api } from "@/lib/api";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { filterProducts, sortByName, ALL_CATEGORIES, type Product, type UnitId } from "@/lib/products";
import {
  ALL_DAYS,
  daysWithSales,
  filterSales,
  newestFirst,
  saleTotal,
  type DayFilter,
  type NewSaleItem,
  type Sale,
} from "@/lib/sales";

/*
 * How the Sales screen gets and changes its data, written the way a real API works (the same
 * way as lib/products-api.ts): the screen asks for one page of sales at a time (10 per page),
 * and recording or cancelling a sale goes through here too.
 *
 * createBackendSalesApi() calls the backend's /api/sales, as the signed-in user.
 * createSampleSalesApi() keeps a sample shop's sales and stock in memory instead (they reset when
 * the page reloads), for sample builds and the browser tests. salesApiFor() picks between them.
 */

/** How many sales one page shows (and one request fetches). */
export const SALES_PAGE_SIZE = 10;

/** How many products the checkout's search shows at once. */
export const PRODUCT_MATCHES = 8;

export type SaleQuery = {
  /** 1 for the first page. Pages past the end come back as the last page. */
  page: number;
  search: string;
  day: DayFilter;
};

export type SalePage = {
  /** The sales on this page: at most SALES_PAGE_SIZE, newest first. */
  items: Sale[];
  /** How many sales match the search and filter, across all pages. */
  total: number;
  /** The page these items are from (after any adjustment past the end). */
  page: number;
  pageCount: number;
};

export type SalesApi = {
  listSales(query: SaleQuery): Promise<SalePage>;
  /** The days that have sales, newest first. */
  listDays(): Promise<string[]>;
  /** The products you can sell, with what's in stock now. */
  listProducts(): Promise<Product[]>;
  /**
   * The shop's products whose name or barcode contains the search text, sorted by name, at most
   * PRODUCT_MATCHES: the choices under the checkout's scan box. A sale can only include these,
   * never a product that isn't in your products. (Backend: GET /api/inventory?search=…&pageSize=8.)
   */
  findProducts(search: string): Promise<Product[]>;
  /** Records a sale and takes its items out of stock, like the database's record_sale. */
  recordSale(items: NewSaleItem[], soldAt: string): Promise<Sale>;
  /** Cancels a sale and puts its items back in stock, like the database's void_sale. */
  cancelSale(id: string, reason: string): Promise<Sale>;
  /** The page a sale is on for this search and filter, or null if it doesn't match them. */
  pageOf(id: string, query: Omit<SaleQuery, "page">): Promise<number | null>;
};

/**
 * One page of sales, worked out from a full list. Used by the in-memory API below,
 * and by the page's first render so the list shows before any request runs.
 */
export function pageOfSales(sales: Sale[], query: SaleQuery, productNames: Record<string, string>): SalePage {
  const matching = newestFirst(filterSales(sales, query.search, query.day, productNames));
  const pageCount = Math.max(1, Math.ceil(matching.length / SALES_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(query.page) || 1), pageCount);
  return {
    items: matching.slice((page - 1) * SALES_PAGE_SIZE, page * SALES_PAGE_SIZE),
    total: matching.length,
    page,
    pageCount,
  };
}

const copySale = (sale: Sale): Sale => ({ ...sale, items: sale.items.map((item) => ({ ...item })) });

type SampleSeed = { sales: Sale[]; products: Product[] };

/** The in-memory stand-in for the sales API, starting from `seed`. `lang` sorts product names. */
export function createSampleSalesApi(seed: SampleSeed, lang: string): SalesApi {
  let sales = seed.sales.map(copySale);
  let products = seed.products.map((product) => ({ ...product }));
  let nextId = 1;

  const productNames = () => Object.fromEntries(products.map((product) => [product.id, product.name]));

  // Stock may go below 0, like in the database: a sale can outrun the last count.
  function moveStock(items: NewSaleItem[], direction: -1 | 1) {
    products = products.map((product) => {
      const units = items.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.quantity, 0);
      return units ? { ...product, quantity: Math.round((product.quantity + direction * units) * 1000) / 1000 } : product;
    });
  }

  return {
    async listSales(query) {
      const result = pageOfSales(sales, query, productNames());
      return { ...result, items: result.items.map(copySale) };
    },

    async listDays() {
      return daysWithSales(sales);
    },

    async listProducts() {
      return products.map((product) => ({ ...product }));
    },

    async findProducts(search) {
      if (search.trim() === "") return [];
      return sortByName(filterProducts(products, search, ALL_CATEGORIES), lang)
        .slice(0, PRODUCT_MATCHES)
        .map((product) => ({ ...product }));
    },

    async recordSale(items, soldAt) {
      const sale: Sale = {
        id: `new-sale-${nextId++}`,
        soldAt,
        status: "completed",
        // What each unit cost the shop is kept with the sale, for profit (like the database's unit_cost).
        items: items.map((item) => ({
          ...item,
          unitCost: products.find((product) => product.id === item.productId)?.unitCost ?? 0,
        })),
        total: saleTotal(items),
      };
      sales = [...sales, sale];
      moveStock(items, -1);
      return copySale(sale);
    },

    async cancelSale(id, reason) {
      const sale = sales.find((candidate) => candidate.id === id);
      if (!sale || sale.status === "void") throw new Error("That sale can't be cancelled.");
      const cancelled: Sale = { ...sale, status: "void", voidReason: reason.trim() || undefined };
      sales = sales.map((candidate) => (candidate.id === id ? cancelled : candidate));
      moveStock(sale.items, 1);
      return copySale(cancelled);
    },

    async pageOf(id, query) {
      const matching = newestFirst(filterSales(sales, query.search, query.day, productNames()));
      const index = matching.findIndex((sale) => sale.id === id);
      return index === -1 ? null : Math.floor(index / SALES_PAGE_SIZE) + 1;
    },
  };
}

// One sample shop per language for the whole visit, so a sale recorded on the New sale page is
// still in the Sales list when you go back to it. Reloading the page starts again from the seed.
const sampleApis = new Map<string, SalesApi>();

/** The in-memory sales API that the Sales and New sale pages share in this browser tab. */
export function sampleSalesApi(seed: SampleSeed, lang: string): SalesApi {
  // On the server, every visit starts fresh: nothing is kept between one visitor and the next.
  if (typeof window === "undefined") return createSampleSalesApi(seed, lang);
  let api = sampleApis.get(lang);
  if (!api) {
    api = createSampleSalesApi(seed, lang);
    sampleApis.set(lang, api);
  }
  return api;
}

/* ---------- The real API: the backend's /api/sales ---------- */

/** A sale as the backend sends it (backend/src/services/sales.services.ts). */
type ApiSale = {
  id: string;
  status: "completed" | "void";
  soldAt: string;
  total: number;
  items: { productId: string; productName: string; unit: UnitId; quantity: number; unitPrice: number; unitCost: number | null }[];
  voidReason: string | null;
};

const fromApi = (sale: ApiSale): Sale => ({
  id: sale.id,
  soldAt: sale.soldAt,
  status: sale.status,
  total: sale.total,
  items: sale.items.map((item) => ({
    productId: item.productId,
    productName: item.productName,
    unit: item.unit,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    // Only the owner sees costs.
    unitCost: item.unitCost ?? 0,
  })),
  voidReason: sale.voidReason ?? undefined,
});

/** The sales API on the backend, as the signed-in user. */
export function createBackendSalesApi(): SalesApi {
  const filters = (query: Omit<SaleQuery, "page">) => ({
    pageSize: SALES_PAGE_SIZE,
    search: query.search.trim(),
    day: query.day === ALL_DAYS ? undefined : query.day,
  });

  return {
    async listSales(query) {
      const result = await api<Omit<SalePage, "items"> & { items: ApiSale[] }>("/api/sales", {
        query: { page: query.page, ...filters(query) },
      });
      return { ...result, items: result.items.map(fromApi) };
    },

    listDays: () => api<string[]>("/api/sales/days"),

    // The backend sends each sale with its products' names and units, so the list needs no
    // separate product list.
    listProducts: async () => [],

    async findProducts(search) {
      if (search.trim() === "") return [];
      const { items } = await api<{ items: Product[] }>("/api/inventory", {
        query: { search: search.trim(), pageSize: PRODUCT_MATCHES },
      });
      return items;
    },

    async recordSale(items, soldAt) {
      const sale = await api<ApiSale>("/api/sales", {
        method: "POST",
        body: {
          items: items.map(({ productId, quantity, unitPrice }) => ({ productId, quantity, unitPrice })),
          soldAt,
        },
      });
      return fromApi(sale);
    },

    async cancelSale(id, reason) {
      const sale = await api<ApiSale>(`/api/sales/${id}`, {
        method: "DELETE",
        body: reason.trim() ? { reason: reason.trim() } : {},
      });
      return fromApi(sale);
    },

    async pageOf(id, query) {
      const { page } = await api<{ page: number | null }>(`/api/sales/${id}/page`, { query: filters(query) });
      return page;
    },
  };
}

let backendApi: SalesApi | null = null;

/**
 * The sales API the screens use: the backend, or the in-memory sample shop in a sample build
 * (lib/data-source.ts). `seed` and `lang` are only used by the sample shop.
 */
export function salesApiFor(seed: SampleSeed, lang: string): SalesApi {
  if (USE_SAMPLE_DATA) return sampleSalesApi(seed, lang);
  backendApi ??= createBackendSalesApi();
  return backendApi;
}

/** A page with nothing on it yet: what the screen shows until the first answer arrives. */
export const EMPTY_SALE_PAGE: SalePage = { items: [], total: 0, page: 1, pageCount: 1 };
