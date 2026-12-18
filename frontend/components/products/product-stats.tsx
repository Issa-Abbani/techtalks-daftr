"use client";

import { useEffect, useState } from "react";

import { LoadFailed } from "@/components/app/load-failed";
import { SkeletonRows } from "@/components/app/skeleton";
import { useSlowLoading } from "@/components/app/use-slow-loading";
import type { ProductRow } from "@/components/products/product-list";
import { fill, formatAsOf, formatMoney, formatPrice, formatQuantity, formatWeekday, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
import { dayOf, daysBefore, productWeek, type Sale } from "@/lib/sales";
import { shopNow, type SalesApi } from "@/lib/sales-api";
import { animationOrder } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** How many of the product's latest sales the window lists. */
const RECENT_SALES = 5;

type ProductStatsProps = {
  lang: Locale;
  product: ProductRow;
  salesApi: SalesApi;
  /** Profit needs costs, which only the owner sees. */
  showCost: boolean;
  dataStatus: Dictionary["dataStatus"];
  strings: Dictionary["products"];
  /** "{n} days" in every plural form. */
  dayForms: Dictionary["dashboard"]["days"];
  cancelledLabel: string;
};

/**
 * A product's sales, on its own page: how much sold in the last 7 days, the money it brought in and
 * the profit, how long the stock lasts at that pace, units sold each day, and its latest sales
 * (cancelled ones marked).
 */
export function ProductStats({
  lang,
  product,
  salesApi,
  showCost,
  dataStatus,
  strings,
  dayForms,
  cancelledLabel,
}: ProductStatsProps) {
  const text = strings.stats;
  // The product's latest sales, and when they were looked up: the 7 days end there.
  const [found, setFound] = useState<{ sales: Sale[]; asOf: Date }>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A skeleton only if the sales take a moment to arrive.
  const slow = useSlowLoading(product.id, found ? product.id : "");

  useEffect(() => {
    let stale = false;
    const asOf = shopNow();
    salesApi.listProductSales(product.id, daysBefore(dayOf(asOf), 6), RECENT_SALES).then(
      (sales) => {
        if (stale) return;
        setFound({ sales, asOf });
        setLoadFailed(false);
      },
      () => {
        if (!stale) setLoadFailed(true);
      }
    );
    return () => {
      stale = true;
    };
  }, [salesApi, product.id, attempt]);

  if (loadFailed) return <LoadFailed strings={dataStatus} onRetry={() => setAttempt((current) => current + 1)} />;
  if (!found) return slow ? <SkeletonRows count={4} label={text.loading} /> : null;
  const { sales, asOf } = found;

  const amount = (n: number) => formatQuantity(lang, n, strings.units[product.unit].amount);
  const week = productWeek(sales, product.id, asOf);
  const busiest = Math.max(...week.byDay.map((entry) => entry.units), 0);
  // At the last 7 days' pace, how many whole days the stock lasts.
  const daysLeft = week.units > 0 && product.quantity > 0 ? Math.floor(product.quantity / (week.units / 7)) : null;
  const recent = sales.slice(0, RECENT_SALES);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">{fill(text.line, { time: formatAsOf(lang, asOf) })}</p>
      {/* What sold, what it brought in, and (for the owner) what it left after costs. */}
      <dl className={cn("grid gap-2", showCost ? "grid-cols-3" : "grid-cols-2")} data-stagger>
        {[
          { label: text.sold, value: amount(week.units) },
          { label: text.revenue, value: formatMoney(week.revenue) },
          ...(showCost ? [{ label: text.profit, value: formatMoney(week.profit) }] : []),
        ].map((stat) => (
          // Less padding on the narrowest phones (280px), so a long label (the Arabic for "Sales") fits three across.
          <div key={stat.label} className="flex min-w-0 flex-col gap-1 rounded-[8px] bg-canvas p-2 min-[360px]:p-3">
            <dt className="text-sm text-muted-foreground">{stat.label}</dt>
            <dd className="text-xl font-semibold break-words text-ink tabular-nums sm:text-2xl">{stat.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-ink">
        {daysLeft !== null ? fill(text.lasts, { days: plural(lang, daysLeft, dayForms) }) : week.units === 0 ? text.notSold : null}
      </p>

      {/* Units sold each day: one column per day, the tallest the busiest. */}
      <section aria-labelledby="product-daily-title" className="flex flex-col gap-2">
        <h3 id="product-daily-title" className="text-base font-semibold text-ink">
          {text.dailyTitle}
        </h3>
        <ol className="grid h-36 grid-cols-7 items-end gap-1.5" data-testid="product-daily">
          {week.byDay.map((entry, index) => (
            <li key={entry.day} className="flex h-full min-w-0 flex-col items-center justify-end gap-1">
              <span className="text-xs text-ink tabular-nums">{entry.units}</span>
              <span
                aria-hidden
                className="bar-rise block w-full max-w-8 rounded-t-[4px] bg-chart-1"
                style={animationOrder(index, { height: `${busiest > 0 ? Math.max(4, (entry.units / busiest) * 80) : 4}px` })}
              />
              <span className="w-full truncate text-center text-xs text-muted-foreground">{formatWeekday(lang, entry.day)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="product-recent-title" className="flex flex-col gap-1">
        <h3 id="product-recent-title" className="text-base font-semibold text-ink">
          {text.recentTitle}
        </h3>
        {recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">{text.noSales}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border" data-stagger data-testid="product-recent-sales">
            {recent.map((sale) => {
              const units = sale.items.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.quantity, 0);
              const money = sale.items
                .filter((item) => item.productId === product.id)
                .reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
              const cancelled = sale.status === "void";
              return (
                <li key={sale.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                  <span className="text-muted-foreground">{formatAsOf(lang, new Date(sale.soldAt))}</span>
                  <span className={cn("flex items-center gap-2 text-ink tabular-nums", cancelled && "text-muted-foreground line-through")}>
                    {amount(units)} · <span dir="ltr">{formatPrice(money)}</span>
                  </span>
                  {cancelled ? (
                    <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[13px] font-semibold text-danger">{cancelledLabel}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

    </div>
  );
}
