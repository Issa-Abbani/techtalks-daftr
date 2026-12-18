import { canSeeCosts, getMe } from "@/lib/me";
import { productsApiFor, type SampleShop } from "@/lib/products-api";
import type { Category, Product } from "@/lib/products";
import { ALL_DAYS, dayOf, daysBefore, newestFirst, type Sale } from "@/lib/sales";
import { salesApiFor, shopNow } from "@/lib/sales-api";
import { onSessionChange } from "@/lib/session";
import { teamApiFor, type SampleTeam } from "@/lib/team-api";

/*
 * Everything the dashboard shows, in one place: the shop's products and categories, its sales of
 * the last 14 days (this week and the one before, to compare), the newest sales, and what the
 * signed-in person may see. From the backend, or from the sample shop in a sample build.
 *
 * The last answer is kept for the visit, so coming back to the dashboard shows it straight away
 * while a fresh one loads (DashboardView). A new log in forgets it: it may be someone else.
 */

/** The sample shop, owner's name included; empty in a real build. */
export type DashboardSeed = { shop: SampleShop; sales: Sale[]; team: SampleTeam; name: string | null };

export type DashboardData = {
  /** The time the numbers are from. */
  asOf: Date;
  products: Product[];
  categories: Category[];
  /** Sales (completed and cancelled) of the 14 days up to asOf, newest first. */
  sales: Sale[];
  /** The five newest sales, whenever they were. */
  recent: Sale[];
  /** The person's own name, or null when they haven't set one. */
  name: string | null;
  /** What they may see: products and stock, sales, and what things cost the shop. */
  can: { products: boolean; sales: boolean; costs: boolean; restock: boolean; sell: boolean };
  /** Setting up the shop, for its owner; null for everyone else. */
  setup: { products: boolean; sale: boolean; team: boolean; business: boolean } | null;
};

const DAYS = 14;

/** The sample shop's dashboard, worked out at once, so a sample build's page is complete from the start. */
export function sampleDashboard(seed: DashboardSeed): DashboardData {
  const asOf = shopNow();
  const since = daysBefore(dayOf(asOf), DAYS - 1);
  return {
    asOf,
    products: seed.shop.products,
    categories: seed.shop.categories,
    sales: newestFirst(seed.sales.filter((sale) => dayOf(sale.soldAt) >= since)),
    recent: newestFirst(seed.sales).slice(0, 5),
    name: seed.name,
    can: { products: true, sales: true, costs: true, restock: true, sell: true },
    // The sample shop has done all but making the business its own.
    setup: { products: seed.shop.products.length > 0, sale: seed.sales.length > 0, team: seed.team.members.length > 1, business: false },
  };
}

let remembered: DashboardData | null = null;
if (typeof window !== "undefined") {
  onSessionChange(() => {
    remembered = null;
  });
}

/** The last dashboard loaded in this visit, or null. */
export function rememberedDashboard() {
  return remembered;
}

/** Loads the dashboard from the backend and remembers it. Asks only for what this person may see. */
export async function loadDashboard(seed: DashboardSeed, lang: string): Promise<DashboardData> {
  const me = await getMe();
  const has = (...permissions: string[]) => permissions.some((permission) => me.permissions.includes(permission));
  const can = {
    // The same rules as the backend's routes.
    products: has("products.view", "sales.create", "stock.adjust"),
    sales: has("sales.create", "sales.void", "reports.view"),
    costs: canSeeCosts(me),
    restock: has("stock.adjust"),
    sell: has("sales.create"),
  };
  const isOwner = me.profile.role === "owner";
  const asOf = shopNow();
  const products = productsApiFor(seed.shop, lang);
  const sales = salesApiFor({ sales: seed.sales, products: seed.shop.products }, lang);

  const [allProducts, categories, lastDays, newest, members] = await Promise.all([
    can.products ? products.listAllProducts() : [],
    can.products ? products.listCategories() : [],
    can.sales ? sales.listSalesSince(daysBefore(dayOf(asOf), DAYS - 1)) : [],
    can.sales ? sales.listSales({ page: 1, search: "", day: ALL_DAYS }).then((page) => page.items) : [],
    isOwner ? teamApiFor(seed.team, lang).listMembers() : [],
  ]);

  remembered = {
    asOf,
    products: allProducts,
    categories,
    sales: lastDays,
    recent: newest.slice(0, 5),
    name: me.profile.name,
    can,
    setup: isOwner
      ? {
          products: allProducts.length > 0,
          sale: newest.length > 0,
          team: members.length > 1,
          business: Boolean(me.organization.description || me.organization.brandColor),
        }
      : null,
  };
  return remembered;
}
