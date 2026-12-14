import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChartColumn } from "lucide-react";

import { SampleTag } from "@/components/app/sample-tag";
import { AssistantLink } from "@/components/assistant/assistant-link";
import { StatusBadge } from "@/components/app/status-badge";
import { BarChart, type BarChartRow } from "@/components/dashboard/bar-chart";
import { FirstRunChecklist } from "@/components/dashboard/first-run-checklist";
import { Greeting } from "@/components/dashboard/greeting";
import { RecentSales } from "@/components/dashboard/recent-sales";
import { RunningLowList } from "@/components/dashboard/running-low-list";
import { StatCard } from "@/components/dashboard/stat-card";
import { summarizeShop } from "@/lib/dashboard";
import { fill, formatAsOf, formatDay, formatList, formatMoney, formatPrice, formatQuantity, plural } from "@/lib/format";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";
import {
  assistantPath,
  businessSettingsPath,
  invitationsSettingsPath,
  newSalePath,
  productPath,
  productsInCategoryPath,
  productsPath,
  restockPath,
  salesOnDayPath,
  salesPath,
  sellPath,
} from "@/lib/routes";
import { dayOf, daysBefore, newestFirst, summarizeDay, summarizeWeek } from "@/lib/sales";
import { sampleAsOf, sampleProducts, type SampleProductId } from "@/lib/sample-dashboard";
import { sampleProductData } from "@/lib/sample-products";
import { sampleSales } from "@/lib/sample-sales";
import { sampleTeam } from "@/lib/sample-team";

export async function generateMetadata({ params }: PageProps<"/[lang]/dashboard">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).dashboard.metaTitle,
    // Replaces the root layout's links, which point at the home pages.
    alternates: { languages: alternateLanguages("/dashboard") },
  };
}

/**
 * The dashboard (the navbar's Home tab). A greeting with yesterday in one line and, until the shop
 * is set up, what's left to do (FirstRunChecklist). Then Ledger's dashboard pattern: at most four stat cards,
 * most important first, then lists and charts:
 * - Total stock value, sold this week, profit this week, products running low
 * - Running low: the products to reorder, most urgent first
 * - How much did you sell each day? (the last 7 days)
 * - What sold best this week? (top 5 products by sales in dollars)
 * - When will each product run out? (days of stock left, Ledger's answer to "sales vs stock")
 * - Which categories bring in the most?
 * - Recent sales, with the way to the Sales screen
 */
export default async function DashboardPage({ params }: PageProps<"/[lang]/dashboard">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dict = getDictionary(lang);
  const { dashboard: t, stockStatus: statusWords } = dict;

  // Sample figures until the backend sends the shop's real stock and sales. The sample sales add up
  // to the products' "sold in the last 7 days", so every number on this page agrees.
  const shop = summarizeShop(sampleProducts, sampleAsOf);
  const catalogue = sampleProductData(dict);
  const productById = Object.fromEntries(catalogue.products.map((product) => [product.id, product]));
  const categoryOf = Object.fromEntries(catalogue.products.map((product) => [product.id, product.categoryId]));
  const categoryName = Object.fromEntries(catalogue.categories.map((category) => [category.id, category.name]));
  const week = summarizeWeek(sampleSales, categoryOf, sampleAsOf);

  // The 7 days before those, to say how this week compares.
  const weekBefore = summarizeWeek(sampleSales, categoryOf, new Date(sampleAsOf.getTime() - 7 * 24 * 60 * 60 * 1000));
  const trendFrom = (now: number, before: number) => {
    if (before <= 0) return undefined; // nothing to compare with
    const percent = Math.round(((now - before) / before) * 100);
    const direction = percent > 0 ? ("up" as const) : percent < 0 ? ("down" as const) : ("same" as const);
    return { direction, text: fill(t.trend[direction], { percent: Math.abs(percent) }) };
  };
  const time = formatAsOf(lang, sampleAsOf);
  // Enough to get back to twice the reorder level: room before it runs low again.
  const restockAmount = (product: { quantity: number; reorderLevel: number }) =>
    Math.max(1, Math.ceil(product.reorderLevel * 2 - product.quantity));
  const name = (id: SampleProductId) => t.sampleProducts[id];
  const sampleTag = <SampleTag label={t.sampleData} />;

  // The line under the greeting: "Yesterday (Thursday 3 December): $135 from 32 sales. Best seller: …".
  const yesterday = summarizeDay(sampleSales, daysBefore(dayOf(sampleAsOf), 1));
  const yesterdayDay = formatDay(lang, yesterday.day);
  const yesterdayText = yesterday.bestSellerId
    ? fill(t.greeting.yesterday, {
        day: yesterdayDay,
        amount: formatMoney(yesterday.total),
        sales: plural(lang, yesterday.count, dict.sales.count),
        product: productById[yesterday.bestSellerId]?.name ?? dict.sales.unknownProduct,
      })
    : fill(t.greeting.noSales, { day: yesterdayDay });
  const firstName = dict.settings.profile.sampleName.split(" ")[0];

  // What a new shop sets up first. The sample shop has done all but the last.
  const steps = [
    { label: t.checklist.products, href: productsPath(lang), done: catalogue.products.length > 0 },
    { label: t.checklist.sale, href: newSalePath(lang), done: sampleSales.length > 0 },
    { label: t.checklist.team, href: invitationsSettingsPath(lang), done: sampleTeam(dict).members.length > 1 },
    { label: t.checklist.business, href: businessSettingsPath(lang), done: false },
  ];

  const dailyRows: BarChartRow[] = week.byDay.map(({ day, total }) => ({
    id: day,
    href: salesOnDayPath(lang, day),
    label: formatDay(lang, day, "short"),
    value: total,
    valueText: formatMoney(total),
  }));
  const bestDay = week.byDay.reduce((best, entry) => (entry.total > best.total ? entry : best), week.byDay[0]);

  const salesRows: BarChartRow[] = shop.topSellers.map((product) => ({
    id: product.id,
    href: productPath(lang, product.id),
    label: name(product.id),
    value: product.sales,
    valueText: formatMoney(product.sales),
  }));

  const daysRows: BarChartRow[] = shop.daysLeft.map((product) => {
    // Whole days: "1 day" until the last unit is gone.
    const days = Math.floor(product.daysLeft ?? 0);
    return {
      id: product.id,
      href: productPath(lang, product.id),
      label: name(product.id),
      value: days,
      valueText: plural(lang, days, t.days),
      note:
        product.status === "healthy" ? undefined : (
          <StatusBadge status={product.status} label={statusWords[product.status]} />
        ),
    };
  });

  const categoryRows: BarChartRow[] = week.byCategory.map(({ categoryId, total }) => ({
    id: categoryId,
    href: productsInCategoryPath(lang, categoryId),
    label: categoryName[categoryId] ?? categoryId,
    value: total,
    valueText: formatMoney(total),
  }));

  const recentRows = newestFirst(sampleSales)
    .slice(0, 5)
    .map((sale) => ({
      id: sale.id,
      time: formatAsOf(lang, new Date(sale.soldAt)),
      items: formatList(
        lang,
        sale.items.map((item) => {
          const product = productById[item.productId];
          return fill(dict.sales.item, {
            product: product?.name ?? dict.sales.unknownProduct,
            quantity: product ? formatQuantity(lang, item.quantity, dict.products.units[product.unit].amount) : item.quantity,
          });
        })
      ),
      total: formatPrice(sale.total),
      cancelled: sale.status === "void",
    }));

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col items-start gap-1">
        <Greeting name={firstName} strings={t.greeting} />
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          {/* Focused when the checklist is hidden. */}
          <h1 id="dashboard-title" tabIndex={-1} className="text-3xl font-semibold tracking-[-0.02em] text-ink outline-none!">
            {t.heading}
          </h1>
          <AssistantLink href={assistantPath(lang)} label={dict.assistant.openLink} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-base text-muted-foreground">{yesterdayText}</p>
          {sampleTag}
        </div>
      </div>

      {steps.every((step) => step.done) ? null : <FirstRunChecklist steps={steps} strings={t.checklist} />}

      {/* Stacked on phones, two per row from 640px, all four from 1280px (Ledger StatCard: never more than four). */}
      <div data-stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          id="stock-value"
          label={t.stockValue.label}
          value={shop.stockValue}
          format="money"
          note={fill(t.stockValue.note, { products: plural(lang, shop.productCount, t.products), time })}
          tag={sampleTag}
          link={{ href: productsPath(lang), label: t.stockValue.link }}
        />
        <StatCard
          id="sold-this-week"
          label={t.sold.label}
          value={week.revenue}
          format="money"
          note={fill(t.sold.note, { time })}
          tag={sampleTag}
          link={{ href: salesPath(lang), label: t.sold.link }}
          trend={trendFrom(week.revenue, weekBefore.revenue)}
          days={{ values: week.byDay.map((day) => day.total), label: fill(t.trend.days, { label: t.sold.label }) }}
        />
        <StatCard
          id="profit-this-week"
          label={t.profit.label}
          value={week.profit}
          format="money"
          note={fill(t.profit.note, { time })}
          tag={sampleTag}
          link={{ href: salesPath(lang), label: t.profit.link }}
          trend={trendFrom(week.profit, weekBefore.profit)}
          days={{ values: week.byDay.map((day) => Math.max(0, day.profit)), label: fill(t.trend.days, { label: t.profit.label }) }}
        />
        <StatCard
          id="low-count"
          label={t.lowCount.label}
          value={shop.runningLow.length}
          format="number"
          note={fill(t.lowCount.note, { time })}
          tag={sampleTag}
          link={{ href: "#running-low", label: t.lowCount.link }}
        />
      </div>

      {/* One column until 1280px, so charts never squeeze next to the side rail. From 1280px two
          columns, each a stack, so a tall card on one side doesn't leave a gap on the other. */}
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
              href: productPath(lang, product.id),
              restock: {
                label: fill(t.actions.restock, { n: restockAmount(product) }),
                spokenLabel: fill(t.actions.restockLabel, { n: restockAmount(product), product: name(product.id) }),
                href: restockPath(lang, product.id, restockAmount(product)),
              },
              sell:
                product.quantity > 0
                  ? { label: t.actions.sell, spokenLabel: fill(t.actions.sellLabel, { product: name(product.id) }), href: sellPath(lang, product.id) }
                  : undefined,
            }))}
            empty={{ title: t.runningLow.emptyTitle, line: t.runningLow.emptyLine }}
          />
          <BarChart
            id="daily-sales"
            title={t.daily.title}
            summary={
              week.revenue > 0
                ? fill(t.daily.summary, { time, day: formatDay(lang, bestDay.day), amount: formatMoney(bestDay.total) })
                : ""
            }
            tag={sampleTag}
            rows={week.revenue > 0 ? dailyRows : []}
            axisTitle={t.daily.axis}
            formatTick={formatMoney}
            table={{ toggle: t.showTable, labelHeader: t.dayHeader, valueHeader: t.topSellers.valueHeader }}
            empty={{ Icon: ChartColumn, title: t.daily.emptyTitle, line: t.daily.emptyLine }}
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
        <div className="flex flex-col gap-6">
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
          <BarChart
            id="category-sales"
            title={t.categories.title}
            summary={
              categoryRows.length > 0
                ? fill(t.categories.summary, { time, category: categoryRows[0].label, amount: categoryRows[0].valueText })
                : ""
            }
            tag={sampleTag}
            rows={categoryRows}
            axisTitle={t.categories.axis}
            formatTick={formatMoney}
            table={{ toggle: t.showTable, labelHeader: t.categoryHeader, valueHeader: t.topSellers.valueHeader }}
            empty={{ Icon: ChartColumn, title: t.categories.emptyTitle, line: t.categories.emptyLine }}
          />
          <RecentSales
            id="recent-sales"
            title={t.recent.title}
            tag={sampleTag}
            rows={recentRows}
            cancelledLabel={dict.sales.cancelled}
            link={{ href: salesPath(lang), label: t.recent.link }}
            empty={{ title: t.recent.emptyTitle, line: t.recent.emptyLine }}
          />
        </div>
      </div>
    </div>
  );
}
