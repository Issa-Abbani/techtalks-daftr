/*
 * The dashboard (/[lang]/dashboard, the navbar's Home tab).
 *
 * - Stat cards, the running-low list, the charts and recent sales show the numbers worked out from
 *   the sample shop's products and sales, in the right order (expected values come from the same
 *   code, so they stay in sync).
 * - Every invented number is tagged "Sample data".
 * - Charts follow Ledger: bars reachable by keyboard with a tooltip, and "Show as table".
 * - It fits a 375px phone with 44px tap targets, and the Arabic page has no English left.
 * - The shared stock status rule: Expired beats Out of stock beats Low stock beats Healthy.
 */

import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { figuresOf, summarizeShop } from "../../lib/dashboard";
import { formatAsOf, formatDay, formatMoney } from "../../lib/format";
import { newestFirst, summarizeWeek } from "../../lib/sales";
import { sampleAsOf } from "../../lib/sample-dashboard";
import { sampleProductData } from "../../lib/sample-products";
import { sampleSales } from "../../lib/sample-sales";
import { stockStatus } from "../../lib/stock-status";
import { auditLayout } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;
const catalogue = sampleProductData(en as never);
const categoryOf = Object.fromEntries(catalogue.products.map((product) => [product.id, product.categoryId]));
const week = summarizeWeek(sampleSales, categoryOf, sampleAsOf);
const shop = summarizeShop(figuresOf(catalogue.products, week.unitsByProduct), sampleAsOf);

for (const lang of languages) {
  const t = dictionaries[lang].dashboard;
  const status = dictionaries[lang].stockStatus;
  const names = Object.fromEntries(sampleProductData(dictionaries[lang] as never).products.map((product) => [product.id, product.name]));
  const name = (id: string) => names[id];

  test.describe(`${lang}: dashboard`, () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("Home tab is marked and the page has its heading", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.heading);
      const tabs = page.getByRole("navigation", { name: dictionaries[lang].appNav.label });
      await expect(tabs.getByRole("link", { name: dictionaries[lang].appNav.home })).toHaveAttribute("aria-current", "page");
    });

    test("stat cards show the sample figures, each tagged as sample data", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);
      const card = (label: string) => page.getByRole("region", { name: label, exact: true });

      await expect(card(t.stockValue.label)).toContainText(formatMoney(shop.stockValue));
      await expect(card(t.sold.label)).toContainText(formatMoney(week.revenue));
      await expect(card(t.profit.label)).toContainText(formatMoney(week.profit));
      await expect(card(t.lowCount.label)).toContainText(String(shop.runningLow.length));
      // Four stat cards (Ledger's most) + running low + four charts + recent sales, and yesterday under the greeting.
      await expect(page.getByText(t.sampleData, { exact: true })).toHaveCount(11);

      await card(t.lowCount.label).getByRole("link", { name: t.lowCount.link }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/dashboard#running-low$`));
    });

    test("running low lists the products to reorder, most urgent first, with their status", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);
      const rows = page.locator("#running-low li");
      await expect(rows).toHaveCount(shop.runningLow.length);
      for (const [i, product] of shop.runningLow.entries()) {
        await expect(rows.nth(i)).toContainText(name(product.id));
        await expect(rows.nth(i)).toContainText(status[product.status]);
      }
    });

    test("charts are sorted by their answer, reachable by keyboard, and open as a table", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);

      // Days left: soonest to run out first.
      const dayBars = page.locator("#days-left ol a");
      await expect(dayBars).toHaveCount(shop.daysLeft.length);
      await expect(dayBars.first()).toHaveAttribute("aria-label", new RegExp(`^${name(shop.daysLeft[0].id)}: `));

      // Top sellers: five at most, best first, in dollars.
      const salesBars = page.locator("#top-sellers ol a");
      await expect(salesBars).toHaveCount(shop.topSellers.length);
      expect(shop.topSellers.length).toBeLessThanOrEqual(5);
      await expect(salesBars.first()).toHaveAttribute(
        "aria-label",
        `${name(shop.topSellers[0].id)}: ${formatMoney(shop.topSellers[0].sales)}`
      );

      // Keyboard focus shows the tooltip, which repeats what's on screen.
      await salesBars.first().focus();
      await expect(salesBars.first().locator("span").last()).toBeVisible();

      // "Show as table" gives the same numbers.
      const table = page.locator("#top-sellers table");
      await expect(table).toBeHidden();
      await page.locator("#top-sellers summary").click();
      await expect(table.locator("tbody tr")).toHaveCount(shop.topSellers.length);
    });

    test("sales each day, sales by category, and recent sales with the way to the Sales screen", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);

      // The last 7 days, oldest first.
      const dayBars = page.locator("#daily-sales ol a");
      await expect(dayBars).toHaveCount(7);
      await expect(dayBars.first()).toHaveAttribute(
        "aria-label",
        `${formatDay(lang, week.byDay[0].day, "short")}: ${formatMoney(week.byDay[0].total)}`
      );

      // Categories, biggest first.
      const categoryBars = page.locator("#category-sales ol a");
      await expect(categoryBars).toHaveCount(week.byCategory.length);
      const topCategory = dictionaries[lang].products.sampleCategories[week.byCategory[0].categoryId as "coffee"];
      await expect(categoryBars.first()).toHaveAttribute("aria-label", `${topCategory}: ${formatMoney(week.byCategory[0].total)}`);

      // The five newest sales, and a link to all of them.
      const recent = page.locator("#recent-sales li");
      await expect(recent).toHaveCount(5);
      await expect(recent.first()).toContainText(formatAsOf(lang, new Date(newestFirst(sampleSales)[0].soldAt)));
      await page.locator("#recent-sales").getByRole("link", { name: t.recent.link }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/sales$`));
    });

    test("the week compares itself with the one before, and charts and running low lead somewhere useful", async ({ page }) => {
      const before = summarizeWeek(sampleSales, categoryOf, new Date(sampleAsOf.getTime() - 7 * 24 * 60 * 60 * 1000));
      const percent = Math.round(((week.revenue - before.revenue) / before.revenue) * 100);
      await page.goto(`/${lang}/dashboard`);
      const sold = page.getByRole("region", { name: t.sold.label, exact: true });
      await expect(sold).toContainText(
        t.trend[percent > 0 ? "up" : percent < 0 ? "down" : "same"].replace("{percent}", String(Math.abs(percent)))
      );
      await expect(sold.getByRole("img", { name: t.trend.days.replace("{label}", t.sold.label) })).toBeVisible();

      // Restock opens the stock form filled in; Sell starts a sale with the product in it.
      const low = shop.runningLow.find((product) => product.quantity > 0)!;
      const amount = Math.max(1, Math.ceil(low.reorderLevel * 2 - low.quantity));
      const words = (text: string) => text.replace("{n}", String(amount)).replace("{product}", name(low.id));
      await page.getByRole("link", { name: words(t.actions.restockLabel) }).click();
      const form = page.getByRole("dialog");
      await expect(form.getByLabel(dictionaries[lang].stock.form.quantityLabels.restock)).toHaveValue(String(amount));
      await expect(form.getByLabel(dictionaries[lang].stock.form.productLabel, { exact: true })).toContainText(name(low.id));
      await page.goto(`/${lang}/dashboard`);
      await page.getByRole("link", { name: words(t.actions.sellLabel) }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/sales/new$`));
      await expect(page.locator("[data-line]")).toHaveCount(1);
      await expect(page.locator("[data-line]")).toContainText(name(low.id));

      // A day's bar opens that day's sales; a product's bar opens its page.
      await page.goto(`/${lang}/dashboard`);
      await page.locator("#daily-sales ol a").first().click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/sales\\?day=${week.byDay[0].day}$`));
      await page.goto(`/${lang}/dashboard`);
      await page.locator("#top-sellers ol a").first().click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/products/${shop.topSellers[0].id}$`));
    });

    test("fits a phone", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);
      const audit = await auditLayout(page, { minTarget: 44 });
      expect(audit.pageOverflow.scrollWidth).toBe(audit.pageOverflow.clientWidth);
      expect(audit.leaking).toEqual([]);
      expect(audit.overflowingText).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
      expect(audit.smallText).toEqual([]);
    });
  });
}

test.describe("dashboard on wide screens", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the rail marks Home", async ({ page }) => {
    await page.goto("/en/dashboard");
    const rail = page.getByRole("navigation", { name: en.appNav.label });
    await expect(rail.getByRole("link", { name: en.appNav.home })).toHaveAttribute("aria-current", "page");
  });
});

test("ar: the dashboard has no English left", async ({ page }) => {
  await page.goto("/ar/dashboard");
  const text = await page.evaluate(() => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    // The language switcher names the other language in that language ("English" on the Arabic page) on purpose; it is marked data-i18n-ignore.
    copy.querySelectorAll("[data-i18n-ignore], script, style").forEach((element) => element.remove());
    const labels = [...copy.querySelectorAll("[aria-label]")].map((element) => element.getAttribute("aria-label"));
    return [copy.textContent ?? "", ...labels, document.title].join("\n");
  });
  expect(text.match(/[A-Za-z]+/g) ?? []).toEqual([]);
});

test("stock status: Expired beats Out of stock beats Low stock beats Healthy", () => {
  const today = new Date("2026-12-04T12:00:00+02:00");
  const yesterday = new Date("2026-12-03T12:00:00+02:00");
  expect(stockStatus({ quantity: 0, reorderLevel: 5, expiresAt: yesterday }, today)).toBe("expired");
  expect(stockStatus({ quantity: 0, reorderLevel: 5 }, today)).toBe("out");
  expect(stockStatus({ quantity: 5, reorderLevel: 5 }, today)).toBe("low");
  expect(stockStatus({ quantity: 6, reorderLevel: 5 }, today)).toBe("healthy");
});
