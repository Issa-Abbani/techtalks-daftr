import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChartColumn } from "lucide-react";

import { SampleTag } from "@/components/app/sample-tag";
import { StatusBadge } from "@/components/app/status-badge";
import { BarChart, type BarChartRow } from "@/components/dashboard/bar-chart";
import { RunningLowList } from "@/components/dashboard/running-low-list";
import { StatCard } from "@/components/dashboard/stat-card";
import { summarizeShop } from "@/lib/dashboard";
import { fill, formatAsOf, formatMoney, plural } from "@/lib/format";
import { getDictionary } from "@/lib/i18n";
import { hasLocale } from "@/lib/i18n-config";
import { productsPath, salesPath } from "@/lib/routes";
import { sampleAsOf, sampleProducts, type SampleProductId } from "@/lib/sample-dashboard";

export async function generateMetadata({ params }: PageProps<"/[lang]/dashboard">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).dashboard.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: { en: "/en/dashboard", ar: "/ar/dashboard" } },
  };
}

/**
 * The dashboard (the navbar's Home tab). Ledger's dashboard pattern: at most four stat cards,
 * most important first, then lists and charts, in the order of Ledger's dashboard brief:
 * - Total stock value, sold this week, products running low
 * - Running low: the products to reorder, most urgent first
 * - What sold best this week? (top 5 by sales in dollars)
 * - When will each product run out? (days of stock left, Ledger's answer to "sales vs stock")
 */
export default async function DashboardPage({ params }: PageProps<"/[lang]/dashboard">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { dashboard: t, stockStatus: statusWords } = getDictionary(lang);

  // Sample figures until the backend sends the shop's real stock and sales.
  const shop = summarizeShop(sampleProducts, sampleAsOf);
  const time = formatAsOf(lang, sampleAsOf);
  const name = (id: SampleProductId) => t.sampleProducts[id];
  const sampleTag = <SampleTag label={t.sampleData} />;

  const salesRows: BarChartRow[] = shop.topSellers.map((product) => ({
    id: product.id,
    label: name(product.id),
    value: product.sales,
    valueText: formatMoney(product.sales),
  }));

  const daysRows: BarChartRow[] = shop.daysLeft.map((product) => {
    // Whole days: "1 day" until the last unit is gone.
    const days = Math.floor(product.daysLeft ?? 0);
    return {
      id: product.id,
      label: name(product.id),
      value: days,
      valueText: plural(lang, days, t.days),
      note:
        product.status === "healthy" ? undefined : (
          <StatusBadge status={product.status} label={statusWords[product.status]} />
        ),
    };
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{t.heading}</h1>

      {/* Stacked on phones, two per row from 640px, all three from 1024px (Ledger StatCard). */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          id="stock-value"
          label={t.stockValue.label}
          value={formatMoney(shop.stockValue)}
          note={fill(t.stockValue.note, { products: plural(lang, shop.productCount, t.products), time })}
          tag={sampleTag}
          link={{ href: productsPath(lang), label: t.stockValue.link }}
        />
        <StatCard
          id="sold-this-week"
          label={t.sold.label}
          value={formatMoney(shop.soldThisWeek)}
          note={fill(t.sold.note, { time })}
          tag={sampleTag}
          link={{ href: salesPath(lang), label: t.sold.link }}
        />
        <StatCard
          id="low-count"
          label={t.lowCount.label}
          value={String(shop.runningLow.length)}
          note={fill(t.lowCount.note, { time })}
          tag={sampleTag}
          link={{ href: "#running-low", label: t.lowCount.link }}
        />
      </div>

      {/* One column until 1280px, so charts never squeeze next to the side rail. From 1280px two
          columns: the short list and top sellers on one side, the taller days-left chart on the other. */}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <RunningLowList
            id="running-low"
            title={t.runningLow.title}
            tag={sampleTag}
            rows={shop.runningLow.map((product) => ({
              id: product.id,
              name: name(product.id),
              detail: fill(t.runningLow.left, { qty: product.quantity, level: product.reorderLevel }),
              status: product.status,
              statusLabel: statusWords[product.status],
            }))}
            empty={{ title: t.runningLow.emptyTitle, line: t.runningLow.emptyLine }}
          />
          <BarChart
            id="top-sellers"
            title={t.topSellers.title}
            summary={
              salesRows.length > 0
                ? fill(t.topSellers.summary, { time, product: salesRows[0].label, amount: salesRows[0].valueText })
                : ""
            }
            tag={sampleTag}
            rows={salesRows}
            axisTitle={t.topSellers.axis}
            formatTick={formatMoney}
            table={{ toggle: t.showTable, labelHeader: t.productHeader, valueHeader: t.topSellers.valueHeader }}
            empty={{ Icon: ChartColumn, title: t.topSellers.emptyTitle, line: t.topSellers.emptyLine }}
          />
        </div>
        <BarChart
          id="days-left"
          title={t.daysLeft.title}
          summary={
            daysRows.length > 0
              ? fill(t.daysLeft.summary, { time, product: daysRows[0].label, days: daysRows[0].valueText })
              : ""
          }
          tag={sampleTag}
          rows={daysRows}
          axisTitle={t.daysLeft.axis}
          formatTick={String}
          table={{ toggle: t.showTable, labelHeader: t.productHeader, valueHeader: t.daysLeft.valueHeader }}
          empty={{ Icon: ChartColumn, title: t.daysLeft.emptyTitle, line: t.daysLeft.emptyLine }}
        />
      </div>
    </div>
  );
}
