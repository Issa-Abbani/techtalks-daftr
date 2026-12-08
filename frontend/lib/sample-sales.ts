import { sampleAsOf, sampleProducts } from "@/lib/sample-dashboard";
import { dayOf, daysBefore, saleTotal, type Sale, type SaleItem } from "@/lib/sales";

/*
 * Made-up sales for the Sales screen and the dashboard until the backend sends a shop's real ones.
 *
 * Two weeks of sales of the dashboard's 8 products. The last 7 days add up exactly to the
 * dashboard's "sold in the last 7 days" for each product, so the screens agree; the week before
 * is a little quieter, and two sales were cancelled. The "random" choices come from a fixed seed,
 * so the sales are the same on every load, on the server and in the browser.
 */

/** Busier at the weekend. Index = day of the week, 0 = Sunday. */
const DAY_WEIGHTS = [1.2, 0.9, 0.9, 1.0, 1.0, 1.1, 1.4];
/** The week before sold a bit less. */
const WEEK_BEFORE = 0.85;
/** Opening hours, in minutes after midnight: 07:00 to 21:00. */
const OPENS = 7 * 60;
const CLOSES = 21 * 60;

/** A small, fixed-seed random number generator (mulberry32): the same numbers every time. */
function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Splits `total` whole units over the days in proportion to `weights`, adding up exactly. */
function spread(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((weight) => (total * weight) / sum);
  const counts = shares.map(Math.floor);
  // Hand out what's left to the days with the biggest remainders.
  const order = shares.map((share, i) => [share - Math.floor(share), i]).sort((a, b) => b[0] - a[0]);
  const left = total - counts.reduce((a, b) => a + b, 0);
  for (let k = 0; k < left; k++) counts[order[k][1]] += 1;
  return counts;
}

function generateSampleSales(): Sale[] {
  const random = seededRandom(2026);
  const lastDay = dayOf(sampleAsOf);
  // The as-of day is only open from 07:00 until the as-of time (10:42 in Lebanon).
  const asOfParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Beirut",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(sampleAsOf);
  const part = (type: "hour" | "minute") => Number(asOfParts.find((p) => p.type === type)?.value);
  const asOfMinute = part("hour") * 60 + part("minute");

  const weekDays = (weeksBack: number) =>
    Array.from({ length: 7 }, (_, i) => daysBefore(lastDay, 7 * weeksBack + 6 - i));
  const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
  const prices = Object.fromEntries(sampleProducts.map((product) => [product.id, product]));

  // Units of each product sold on each day.
  const unitsPerDay = new Map<string, Map<string, number>>();
  for (const [weeksBack, scale] of [[1, WEEK_BEFORE], [0, 1]] as const) {
    const days = weekDays(weeksBack);
    const weights = days.map((day) => DAY_WEIGHTS[weekday(day)] * (day === lastDay ? 0.25 : 1));
    for (const product of sampleProducts) {
      spread(Math.round(product.soldLast7Days * scale), weights).forEach((units, i) => {
        const day = unitsPerDay.get(days[i]) ?? new Map<string, number>();
        day.set(product.id, units);
        unitsPerDay.set(days[i], day);
      });
    }
  }

  const sales: Omit<Sale, "id">[] = [];
  for (const [day, units] of [...unitsPerDay].sort(([a], [b]) => a.localeCompare(b))) {
    // Make tickets of 1 to 3 different products, 1 or 2 of each, until the day's units are used up.
    const tickets: SaleItem[][] = [];
    while ([...units.values()].some((left) => left > 0)) {
      const available = [...units].filter(([, left]) => left > 0).map(([id]) => id);
      const count = Math.min(available.length, 1 + Math.floor(random() * 3));
      const ticket: SaleItem[] = [];
      for (let k = 0; k < count; k++) {
        const id = available.splice(Math.floor(random() * available.length), 1)[0];
        const quantity = Math.min(units.get(id) ?? 0, random() < 0.3 ? 2 : 1);
        units.set(id, (units.get(id) ?? 0) - quantity);
        ticket.push({ productId: id, quantity, unitPrice: prices[id].unitPrice, unitCost: prices[id].unitCost });
      }
      tickets.push(ticket);
    }

    // Spread the tickets over the opening hours, in time order.
    const closes = day === lastDay ? asOfMinute - 1 : CLOSES;
    const minutes = tickets.map(() => OPENS + Math.floor(random() * (closes - OPENS))).sort((a, b) => a - b);
    tickets.forEach((items, i) => {
      const time = `${String(Math.floor(minutes[i] / 60)).padStart(2, "0")}:${String(minutes[i] % 60).padStart(2, "0")}`;
      sales.push({
        soldAt: new Date(`${day}T${time}:00+02:00`).toISOString(), // Lebanon is UTC+2 in winter
        status: "completed",
        items,
        total: saleTotal(items),
      });
    });
  }

  // Two cancelled sales: extra tickets that were rung up and then undone, so they don't change the totals.
  const cancelled = (day: string, time: string, items: [string, number][]): Omit<Sale, "id"> => {
    const lines = items.map(([id, quantity]) => ({ productId: id, quantity, unitPrice: prices[id].unitPrice, unitCost: prices[id].unitCost }));
    return { soldAt: new Date(`${day}T${time}:00+02:00`).toISOString(), status: "void", items: lines, total: saleTotal(lines) };
  };
  sales.push(cancelled(daysBefore(lastDay, 2), "15:20", [["croissant", 2], ["milk", 1]]));
  sales.push(cancelled(daysBefore(lastDay, 9), "11:05", [["espresso", 1]]));

  return sales
    .sort((a, b) => a.soldAt.localeCompare(b.soldAt))
    .map((sale, i) => ({ id: `sale-${i + 1}`, ...sale }));
}

/** The sample shop's sales of the last two weeks, oldest first. */
export const sampleSales: Sale[] = generateSampleSales();
