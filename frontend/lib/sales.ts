import { MAX_AMOUNT, WHOLE_UNITS, normalizeForSearch, parseAmount, westernDigits, type Product, type UnitId } from "@/lib/products";

/*
 * The rules behind the Sales screen and the dashboard's sales numbers: what a sale is, how search
 * and the day filter pick sales, how the checkout (the New sale page) works, and a week's totals.
 * Pure functions with no React and no wording: the screen turns the error codes below into
 * sentences from the locale files ("sales.checkout.errors").
 *
 * The shapes follow the database (supabase/migrations/..._tables.sql and ..._stock_and_sales.sql):
 * a sale has items (product, quantity, price per unit, and what one unit cost the shop), a total
 * and a time. Sales are never deleted: cancelling one (the database calls it "void") keeps it in
 * the list, marks it cancelled and puts its products back in stock.
 */

export type SaleItem = {
  productId: string;
  quantity: number;
  /** What one unit was sold for in this sale, in dollars. */
  unitPrice: number;
  /** What one unit cost the shop when it was sold, for profit. 0 when you may not see costs. */
  unitCost: number;
  /** The product's name and unit as the backend sends them with the sale, so a sale names its
   * products even when they've since been deleted. Not in sample sales. */
  productName?: string;
  unit?: UnitId;
};

export type Sale = {
  id: string;
  /** When it was sold, as an ISO time, so it passes from the server to the browser as it is. */
  soldAt: string;
  /** "void" is a cancelled sale, the database's word for it. */
  status: "completed" | "void";
  items: SaleItem[];
  /** The items added up, each rounded to cents first, the way the database works out total_amount. */
  total: number;
  /** Why it was cancelled, if the owner said. */
  voidReason?: string;
};

const cents = (amount: number) => Math.round(amount * 100) / 100;

/** What a sale comes to: each line rounded to cents, then added up (like the database's record_sale). */
export function saleTotal(items: Pick<SaleItem, "quantity" | "unitPrice">[]) {
  return cents(items.reduce((sum, item) => sum + cents(item.quantity * item.unitPrice), 0));
}

/* ---------- Days ---------- */

// Shops count days in their own time zone, not UTC: a sale at 01:00 in Beirut belongs to that day.
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Beirut",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The Lebanese calendar day of a time, as "2026-12-04". */
export function dayOf(time: string | Date) {
  return dayFormat.format(new Date(time));
}

/** The day `days` before `day`: ("2026-12-04", 6) -> "2026-11-28". */
export function daysBefore(day: string, days: number) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date - days)).toISOString().slice(0, 10);
}

/** Newest first. ISO times in UTC sort correctly as plain text. */
export function newestFirst(sales: Sale[]) {
  return [...sales].sort((a, b) => b.soldAt.localeCompare(a.soldAt));
}

/** The days that have sales, newest first: the choices in the day filter. */
export function daysWithSales(sales: Sale[]) {
  return [...new Set(sales.map((sale) => dayOf(sale.soldAt)))].sort().reverse();
}

/* ---------- Search and filter ---------- */

/** The day filter's "All days" choice. */
export const ALL_DAYS = "all";
/** A day like "2026-12-04", or "all". */
export type DayFilter = string;

/** The sales on the chosen day that include a product whose name contains the search text. */
export function filterSales(sales: Sale[], query: string, day: DayFilter, productNames: Record<string, string>) {
  const wanted = normalizeForSearch(query);
  return sales.filter(
    (sale) =>
      (day === ALL_DAYS || dayOf(sale.soldAt) === day) &&
      (wanted === "" ||
        sale.items.some((item) =>
          normalizeForSearch(productNames[item.productId] ?? item.productName ?? "").includes(wanted)
        ))
  );
}

/* ---------- Checking a sale's lines ---------- */

/** One product line of the sale being rung up, as typed. */
export type SaleLineValues = { productId: string; quantity: string; unitPrice: string };
export type SaleLineField = keyof SaleLineValues;

/** Why a field was rejected. Each maps to a sentence in "sales.checkout.errors". */
type SaleLineError =
  | "productRequired"
  | "quantityRequired"
  | "quantityInvalid"
  | "wholeNumber"
  | "priceRequired"
  | "priceInvalid"
  | "tooBig";

export type SaleLineErrors = Partial<Record<SaleLineField, SaleLineError>>;

/** An item ready to sell. What it cost the shop is filled in when the sale is recorded. */
export type NewSaleItem = Omit<SaleItem, "unitCost" | "productName" | "unit">;

/** The order of a line's fields on screen, so the first error found is the first one shown. */
export const SALE_LINE_FIELDS: SaleLineField[] = ["productId", "quantity", "unitPrice"];

const isBlank = (line: SaleLineValues) => !line.productId && !line.quantity.trim() && !line.unitPrice.trim();

/**
 * Checks the sale's product lines. Returns the errors of each line (in the same order), or the
 * items to sell. Untouched lines are skipped, but a sale needs at least one product.
 * Like the database: quantities above 0, prices of 0 or more with at most two decimals.
 */
export function validateSaleLines(
  lines: SaleLineValues[],
  products: Product[]
): { errors: SaleLineErrors[] } | { errors: null; items: NewSaleItem[] } {
  const errors: SaleLineErrors[] = lines.map(() => ({}));
  if (lines.every(isBlank)) {
    errors[0] = { productId: "productRequired" };
    return { errors };
  }

  const items: NewSaleItem[] = [];
  lines.forEach((line, index) => {
    if (isBlank(line)) return;
    const lineErrors = errors[index];
    const product = products.find((candidate) => candidate.id === line.productId);
    if (!product) lineErrors.productId = "productRequired";

    let quantity: number | null = null;
    if (!line.quantity.trim()) lineErrors.quantity = "quantityRequired";
    else {
      quantity = parseAmount(line.quantity);
      if (quantity === null || quantity <= 0) lineErrors.quantity = "quantityInvalid";
      else if (quantity >= MAX_AMOUNT) lineErrors.quantity = "tooBig";
      // 2.5 kg is fine; 2.5 boxes isn't.
      else if (product && WHOLE_UNITS.includes(product.unit) && !Number.isInteger(quantity)) lineErrors.quantity = "wholeNumber";
    }

    let unitPrice: number | null = null;
    if (!line.unitPrice.trim()) lineErrors.unitPrice = "priceRequired";
    else {
      unitPrice = parseAmount(line.unitPrice);
      if (unitPrice === null || !/^\d+(\.\d{1,2})?$/.test(String(unitPrice))) lineErrors.unitPrice = "priceInvalid";
      else if (unitPrice >= MAX_AMOUNT) lineErrors.unitPrice = "tooBig";
    }

    if (product && Object.keys(lineErrors).length === 0) {
      items.push({ productId: product.id, quantity: quantity as number, unitPrice: unitPrice as number });
    }
  });

  return errors.some((lineErrors) => Object.keys(lineErrors).length > 0) ? { errors } : { errors: null, items };
}

/* ---------- The checkout (the New sale page) ---------- */

/** A price as the form shows it: "2.50" rather than "2.5", and "3" for whole dollars. */
export function priceText(price: number) {
  return Number.isInteger(price) ? String(price) : price.toFixed(2);
}

/** The quantity after + (1) or − (−1). It never goes below 1; to sell less, type it (0.5 kg). */
export function stepQuantity(quantity: string, step: 1 | -1) {
  const current = parseAmount(quantity);
  if (current === null) return "1";
  // Rounded to the database's 3 decimals, so 0.1 + 1 stays 1.1 and not 1.0999999.
  return String(Math.max(1, Math.round((current + step) * 1000) / 1000));
}

/**
 * Adds one of a product to the sale being rung up. A product already in the sale gets 1 more on
 * its line, so scanning the same thing twice sells two. A new product gets its own line at the
 * top, right under the scan box where the person is looking, priced from the product.
 */
export function addToSale(lines: SaleLineValues[], product: Product): SaleLineValues[] {
  const line = lines.find((candidate) => candidate.productId === product.id);
  if (!line) return [{ productId: product.id, quantity: "1", unitPrice: priceText(product.unitPrice) }, ...lines];
  return lines.map((candidate) => (candidate === line ? { ...line, quantity: stepQuantity(line.quantity, 1) } : candidate));
}

/**
 * The product whose barcode is exactly `code`, if one of these has it. A scanner types the whole
 * code, so part of a code is no match. Arabic digits count as the same digits.
 */
export function productWithCode(products: Product[], code: string) {
  const wanted = westernDigits(code.trim());
  return wanted === "" ? undefined : products.find((product) => product.sku === wanted);
}

/** A time the way a date-and-time field holds it, in the phone's own time: "2026-12-11T09:30". */
export function dateTimeValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Why the time in "Change time" was rejected. Each maps to a sentence in "sales.checkout.errors". */
export type SaleTimeError = "timeRequired" | "timeFuture";

/**
 * Checks the time typed in "Change time" (a value like "2026-12-11T09:30", in the phone's own
 * time) and returns it as an ISO time for the database's sold_at. Like record_sale, a sale
 * can't be in the future.
 */
export function checkSaleTime(value: string, now: Date): { error: SaleTimeError } | { error: null; soldAt: string } {
  const time = new Date(value);
  if (!value || Number.isNaN(time.getTime())) return { error: "timeRequired" };
  if (time > now) return { error: "timeFuture" };
  return { error: null, soldAt: time.toISOString() };
}

/* ---------- At the till ---------- */

/**
 * The products rung up most often, best first: the till's one-tap buttons. Counts the sales each
 * product is in rather than its units, so a bag of 100 sweets doesn't beat the daily coffee.
 */
export function bestSellers(sales: Sale[], products: Product[], count: number) {
  const timesSold = new Map<string, number>();
  for (const sale of sales) {
    if (sale.status !== "completed") continue;
    for (const item of sale.items) timesSold.set(item.productId, (timesSold.get(item.productId) ?? 0) + 1);
  }
  return products
    .filter((product) => timesSold.has(product.id))
    .sort((a, b) => timesSold.get(b.id)! - timesSold.get(a.id)!)
    .slice(0, count);
}

/** What to give back from a typed payment (below 0 when it's not enough), or null while it isn't a number. */
export function changeFor(paid: string, total: number) {
  const amount = parseAmount(paid);
  return amount === null || amount < 0 ? null : cents(amount - total);
}

/** The three nearest amounts a customer pays with notes: $8.50 -> 10, 20, 50; $23 -> 25, 30, 40. */
export function likelyPayments(total: number) {
  if (total <= 0) return [];
  const above = [5, 10, 20, 50, 100].map((note) => Math.ceil(total / note) * note).filter((amount) => amount > total);
  return [...new Set(above)].sort((a, b) => a - b).slice(0, 3);
}

/* ---------- A week of sales, for the dashboard ---------- */

/** One day in a line: what came in, from how many sales, and what sold most (null when nothing did). */
export function summarizeDay(sales: Sale[], day: string) {
  const onDay = sales.filter((sale) => sale.status === "completed" && dayOf(sale.soldAt) === day);
  const units = new Map<string, number>();
  for (const sale of onDay) for (const item of sale.items) units.set(item.productId, (units.get(item.productId) ?? 0) + item.quantity);
  const [best] = [...units].sort(([, a], [, b]) => b - a);
  return { day, total: cents(onDay.reduce((sum, sale) => sum + sale.total, 0)), count: onDay.length, bestSellerId: best?.[0] ?? null };
}

export type WeekSummary = {
  /** Money taken by completed sales, in dollars. */
  revenue: number;
  /** Revenue minus what the products sold cost the shop. */
  profit: number;
  saleCount: number;
  /** One entry per day, oldest first: the 7 days ending on the as-of day. Money taken, and profit. */
  byDay: { day: string; total: number; profit: number }[];
  /** Money taken per category, biggest first. */
  byCategory: { categoryId: string; total: number }[];
  /** Units sold per product id. */
  unitsByProduct: Record<string, number>;
};

/**
 * Completed sales in the 7 Lebanese calendar days ending on the as-of day (up to the as-of time).
 * Cancelled sales don't count: their money was given back. Products without a category
 * (`categoryOf` null) count everywhere except the by-category totals.
 */
export function summarizeWeek(sales: Sale[], categoryOf: Record<string, string | null>, asOf: Date): WeekSummary {
  const lastDay = dayOf(asOf);
  const days = Array.from({ length: 7 }, (_, i) => daysBefore(lastDay, 6 - i));
  const week = sales.filter(
    (sale) => sale.status === "completed" && days.includes(dayOf(sale.soldAt)) && new Date(sale.soldAt) <= asOf
  );

  const byDay = new Map(days.map((day) => [day, 0]));
  const profitByDay = new Map(days.map((day) => [day, 0]));
  const byCategory = new Map<string, number>();
  const unitsByProduct: Record<string, number> = {};
  let profit = 0;

  for (const sale of week) {
    const day = dayOf(sale.soldAt);
    byDay.set(day, cents((byDay.get(day) ?? 0) + sale.total));
    for (const item of sale.items) {
      const line = cents(item.quantity * item.unitPrice);
      const category = categoryOf[item.productId];
      if (category) byCategory.set(category, cents((byCategory.get(category) ?? 0) + line));
      unitsByProduct[item.productId] = (unitsByProduct[item.productId] ?? 0) + item.quantity;
      profit += line - item.quantity * item.unitCost;
      profitByDay.set(day, (profitByDay.get(day) ?? 0) + line - item.quantity * item.unitCost);
    }
  }

  return {
    revenue: cents(week.reduce((sum, sale) => sum + sale.total, 0)),
    profit: cents(profit),
    saleCount: week.length,
    byDay: days.map((day) => ({ day, total: byDay.get(day) ?? 0, profit: cents(profitByDay.get(day) ?? 0) })),
    byCategory: [...byCategory].map(([categoryId, total]) => ({ categoryId, total })).sort((a, b) => b.total - a.total),
    unitsByProduct,
  };
}

export type ProductWeek = {
  /** Units sold (completed sales only). */
  units: number;
  /** Money those units brought in, in dollars. */
  revenue: number;
  /** Revenue minus what the units cost the shop. */
  profit: number;
  /** Units sold each day, oldest first: the 7 days ending on the as-of day. */
  byDay: { day: string; units: number }[];
};

/**
 * One product's sales over the same 7 days as the dashboard (summarizeWeek): the product's
 * "Sales" window on the Products page. Cancelled sales don't count.
 */
export function productWeek(sales: Sale[], productId: string, asOf: Date): ProductWeek {
  const lastDay = dayOf(asOf);
  const days = Array.from({ length: 7 }, (_, i) => daysBefore(lastDay, 6 - i));
  const byDay = new Map(days.map((day) => [day, 0]));
  let units = 0;
  let revenue = 0;
  let profit = 0;

  for (const sale of sales) {
    const day = dayOf(sale.soldAt);
    if (sale.status !== "completed" || !byDay.has(day) || new Date(sale.soldAt) > asOf) continue;
    for (const item of sale.items) {
      if (item.productId !== productId) continue;
      units += item.quantity;
      byDay.set(day, (byDay.get(day) ?? 0) + item.quantity);
      const line = cents(item.quantity * item.unitPrice);
      revenue += line;
      profit += line - item.quantity * item.unitCost;
    }
  }

  // Kilograms and litres can be fractions: keep the 3 decimals stock is kept to.
  const quantity = (n: number) => Math.round(n * 1000) / 1000;
  return {
    units: quantity(units),
    revenue: cents(revenue),
    profit: cents(profit),
    byDay: days.map((day) => ({ day, units: quantity(byDay.get(day) ?? 0) })),
  };
}
