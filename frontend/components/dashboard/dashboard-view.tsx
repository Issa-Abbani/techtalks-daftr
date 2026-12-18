"use client";

import { useCallback, useEffect, useState } from "react";
import { ChartColumn } from "lucide-react";

import { LoadFailed } from "@/components/app/load-failed";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { SampleTag } from "@/components/app/sample-tag";
import { StatusBadge } from "@/components/app/status-badge";
import { AssistantLink } from "@/components/assistant/assistant-link";
import { BarChart, type BarChartRow } from "@/components/dashboard/bar-chart";
import { FirstRunChecklist } from "@/components/dashboard/first-run-checklist";
import { Greeting } from "@/components/dashboard/greeting";
import { RecentSales } from "@/components/dashboard/recent-sales";
import { RunningLowList } from "@/components/dashboard/running-low-list";
import { StatCard } from "@/components/dashboard/stat-card";
import { figuresOf, summarizeShop } from "@/lib/dashboard";
import {
  loadDashboard,
  rememberedDashboard,
  sampleDashboard,
  type DashboardData,
  type DashboardSeed,
} from "@/lib/dashboard-data";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { fill, formatAsOf, formatDay, formatList, formatMoney, formatPrice, formatQuantity, plural } from "@/lib/format";
import type { Dictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-config";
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
import { dayOf, daysBefore, summarizeDay, summarizeWeek } from "@/lib/sales";

type DashboardViewProps = {
  lang: Locale;
  /** The sample shop in a sample build; empty otherwise, as everything then comes from the backend. */
  seed: DashboardSeed;
  strings: Dictionary["dashboard"];
  statusWords: Dictionary["stockStatus"];
  saleWords: Pick<Dictionary["sales"], "item" | "unknownProduct" | "count" | "cancelled">;
  units: Dictionary["products"]["units"];
  assistantLabel: string;
  dataStatus: Dictionary["dataStatus"];
  loadingLabel: string;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The dashboard (the navbar's Home tab). A greeting with yesterday in one line and, until the shop
 * is set up, what's left to do (FirstRunChecklist, for the owner). Then Ledger's dashboard pattern:
 * at most four stat cards, most important first, then lists and charts:
 * - Total stock value, sold this week, profit this week, products running low
 * - Running low: the products to reorder, most urgent first
 * - How much did you sell each day? (the last 7 days)
 * - What sold best this week? (top 5 products by sales in dollars)
 * - When will each product run out? (days of stock left, Ledger's answer to "sales vs stock")
 * - Which categories bring in the most?
 * - Recent sales, with the way to the Sales screen
 *
 * The numbers are the shop's own, from the backend (lib/dashboard-data.ts); a sample build shows the
 * sample shop's, each card tagged "Sample data". People see only what their role lets them:
 * stock value and profit need costs (the owner), sales need a sales permission, stock a products one.
 */
export function DashboardView(props: DashboardViewProps) {
  const { lang, seed, dataStatus, loadingLabel } = props;
  // The last dashboard of this visit shows at once while a fresh one loads.
  const [data, setData] = useState<DashboardData | null>(() =>
    USE_SAMPLE_DATA ? sampleDashboard(seed) : rememberedDashboard()
  );
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    if (USE_SAMPLE_DATA) return;
    loadDashboard(seed, lang)
      .then((fresh) => {
        setData(fresh);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [seed, lang]);
  useEffect(load, [load]);

  if (data) return <Dashboard {...props} data={data} />;
  if (failed) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{props.strings.heading}</h1>
        <LoadFailed
          strings={dataStatus}
          onRetry={() => {
            setFailed(false);
            load();
          }}
        />
      </div>
    );
  }
  return <PageSkeleton label={loadingLabel} />;
}

function Dashboard({
  lang,
  data,
  strings: t,
  statusWords,
  saleWords,
  units,
  assistantLabel,
}: DashboardViewProps & { data: DashboardData }) {
  const { asOf, products, categories, sales, recent, can, setup } = data;

  const productById = Object.fromEntries(products.map((product) => [product.id, product]));
  const categoryOf = Object.fromEntries(products.map((product) => [product.id, product.categoryId]));
  const categoryName = Object.fromEntries(categories.map((category) => [category.id, category.name]));
  const week = summarizeWeek(sales, categoryOf, asOf);
  const shop = summarizeShop(figuresOf(products, week.unitsByProduct), asOf);
  // The 7 days before those, to say how this week compares.
  const weekBefore = summarizeWeek(sales, categoryOf, new Date(asOf.getTime() - WEEK_MS));

  const trendFrom = (now: number, before: number) => {
    if (before <= 0) return undefined; // nothing to compare with
    const percent = Math.round(((now - before) / before) * 100);
    const direction = percent > 0 ? ("up" as const) : percent < 0 ? ("down" as const) : ("same" as const);
    return { direction, text: fill(t.trend[direction], { percent: Math.abs(percent) }) };
  };
  const time = formatAsOf(lang, asOf);
  // Enough to get back to twice the reorder level: room before it runs low again.
  const restockAmount = (product: { quantity: number; reorderLevel: number }) =>
    Math.max(1, Math.ceil(product.reorderLevel * 2 - product.quantity));
  const name = (id: string) => productById[id]?.name ?? saleWords.unknownProduct;
  const sampleTag = USE_SAMPLE_DATA ? <SampleTag label={t.sampleData} /> : undefined;

  // The line under the greeting: "Yesterday (Thursday 3 December): $135 from 32 sales. Best seller: …".
  const yesterday = summarizeDay(sales, daysBefore(dayOf(asOf), 1));
  const yesterdayDay = formatDay(lang, yesterday.day);
  const yesterdayText = yesterday.bestSellerId
    ? fill(t.greeting.yesterday, {
        day: yesterdayDay,
        amount: formatMoney(yesterday.total),
        sales: plural(lang, yesterday.count, saleWords.count),
        product: name(yesterday.bestSellerId),
      })
    : fill(t.greeting.noSales, { day: yesterdayDay });

  // What a new shop sets up first (the owner's list).
  const steps = setup
    ? [
        { label: t.checklist.products, href: productsPath(lang), done: setup.products },
        { label: t.checklist.sale, href: newSalePath(lang), done: setup.sale },
        { label: t.checklist.team, href: invitationsSettingsPath(lang), done: setup.team },
        { label: t.checklist.business, href: businessSettingsPath(lang), done: setup.business },
      ]
    : [];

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

  const recentRows = recent.map((sale) => ({
    id: sale.id,
    time: formatAsOf(lang, new Date(sale.soldAt)),
    items: formatList(
      lang,
      sale.items.map((item) => {
        const product = productById[item.productId];
        const unit = product?.unit ?? item.unit;
        return fill(saleWords.item, {
          product: product?.name ?? item.productName ?? saleWords.unknownProduct,
          quantity: unit ? formatQuantity(lang, item.quantity, units[unit].amount) : item.quantity,
        });
      })
    ),
    total: formatPrice(sale.total),
    cancelled: sale.status === "void",
  }));

  const runningLow = (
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
        restock: can.restock
          ? {
              label: fill(t.actions.restock, { n: restockAmount(product) }),
              spokenLabel: fill(t.actions.restockLabel, { n: restockAmount(product), product: name(product.id) }),
              href: restockPath(lang, product.id, restockAmount(product)),
            }
          : undefined,
        sell:
          can.sell && product.quantity > 0
            ? { label: t.actions.sell, spokenLabel: fill(t.actions.sellLabel, { product: name(product.id) }), href: sellPath(lang, product.id) }
            : undefined,
      }))}
      empty={{ title: t.runningLow.emptyTitle, line: t.runningLow.emptyLine }}
    />
  );
  const dailySales = (
    <BarChart
      id="daily-sales"
      title={t.daily.title}
      summary={
        week.revenue > 0 ? fill(t.daily.summary, { time, day: formatDay(lang, bestDay.day), amount: formatMoney(bestDay.total) }) : ""
      }
      tag={sampleTag}
      rows={week.revenue > 0 ? dailyRows : []}
      axisTitle={t.daily.axis}
      formatTick={formatMoney}
      table={{ toggle: t.showTable, labelHeader: t.dayHeader, valueHeader: t.topSellers.valueHeader }}
      empty={{ Icon: ChartColumn, title: t.daily.emptyTitle, line: t.daily.emptyLine }}
    />
  );
  const topSellers = (
    <BarChart
      id="top-sellers"
      title={t.topSellers.title}
      summary={salesRows.length > 0 ? fill(t.topSellers.summary, { time, product: salesRows[0].label, amount: salesRows[0].valueText }) : ""}
      tag={sampleTag}
      rows={salesRows}
      axisTitle={t.topSellers.axis}
      formatTick={formatMoney}
      table={{ toggle: t.showTable, labelHeader: t.productHeader, valueHeader: t.topSellers.valueHeader }}
      empty={{ Icon: ChartColumn, title: t.topSellers.emptyTitle, line: t.topSellers.emptyLine }}
    />
  );
  const daysLeft = (
    <BarChart
      id="days-left"
      title={t.daysLeft.title}
      summary={daysRows.length > 0 ? fill(t.daysLeft.summary, { time, product: daysRows[0].label, days: daysRows[0].valueText }) : ""}
      tag={sampleTag}
      rows={daysRows}
      axisTitle={t.daysLeft.axis}
      formatTick={String}
      table={{ toggle: t.showTable, labelHeader: t.productHeader, valueHeader: t.daysLeft.valueHeader }}
      empty={{ Icon: ChartColumn, title: t.daysLeft.emptyTitle, line: t.daysLeft.emptyLine }}
    />
  );
  const categorySales = (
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
  );
  const recentSales = (
    <RecentSales
      id="recent-sales"
      title={t.recent.title}
      tag={sampleTag}
      rows={recentRows}
      cancelledLabel={saleWords.cancelled}
      link={{ href: salesPath(lang), label: t.recent.link }}
      empty={{ title: t.recent.emptyTitle, line: t.recent.emptyLine }}
    />
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col items-start gap-1">
        <Greeting name={data.name?.split(" ")[0] ?? null} strings={t.greeting} />
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          {/* Focused when the checklist is hidden. */}
          <h1 id="dashboard-title" tabIndex={-1} className="text-3xl font-semibold tracking-[-0.02em] text-ink outline-none!">
            {t.heading}
          </h1>
          <AssistantLink href={assistantPath(lang)} label={assistantLabel} />
        </div>
        {can.sales ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-base text-muted-foreground">{yesterdayText}</p>
            {sampleTag}
          </div>
        ) : null}
      </div>

      {steps.length === 0 || steps.every((step) => step.done) ? null : <FirstRunChecklist steps={steps} strings={t.checklist} />}

      {/* Stacked on phones, two per row from 640px, all four from 1280px (Ledger StatCard: never more than four). */}
      <div data-stagger className="grid gap-4 empty:hidden sm:grid-cols-2 xl:grid-cols-4">
        {can.products && can.costs ? (
          <StatCard
            id="stock-value"
            label={t.stockValue.label}
            value={shop.stockValue}
            format="money"
            note={fill(t.stockValue.note, { products: plural(lang, shop.productCount, t.products), time })}
            tag={sampleTag}
            link={{ href: productsPath(lang), label: t.stockValue.link }}
          />
        ) : null}
        {can.sales ? (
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
        ) : null}
        {can.sales && can.costs ? (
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
        ) : null}
        {can.products ? (
          <StatCard
            id="low-count"
            label={t.lowCount.label}
            value={shop.runningLow.length}
            format="number"
            note={fill(t.lowCount.note, { time })}
            tag={sampleTag}
            link={{ href: "#running-low", label: t.lowCount.link }}
          />
        ) : null}
      </div>

      {/* One column until 1280px, so charts never squeeze next to the side rail. From 1280px two
          columns, each a stack, so a tall card on one side doesn't leave a gap on the other. */}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6 empty:hidden">
          {can.products ? runningLow : null}
          {can.sales ? dailySales : null}
          {can.sales && can.products ? topSellers : null}
        </div>
        <div className="flex flex-col gap-6 empty:hidden">
          {can.sales && can.products ? daysLeft : null}
          {can.sales && can.products ? categorySales : null}
          {can.sales ? recentSales : null}
        </div>
      </div>
    </div>
  );
}
