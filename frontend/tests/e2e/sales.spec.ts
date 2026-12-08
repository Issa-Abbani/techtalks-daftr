/*
 * The Sales screen (/[lang]/sales, the navbar's Sales tab).
 *
 * - The rules on their own: sale totals, the "Record sale" form checks, Lebanese calendar days,
 *   search, the sales API (10 per page, stock going down and back up), and that the sample sales
 *   add up to the dashboard's weekly figures.
 * - The list: newest first, 10 per page, "1–10 of 219 sales", Next.
 * - Search by product and the day filter, with the "no match" state.
 * - Recording a sale through the modal: errors, two products, the running total, the message,
 *   the new sale first in the list, and the stock it took. Cancelling a sale: Enter in the reason
 *   doesn't cancel; the sale stays in the list, marked Cancelled.
 * - Phones: cards, the Sales tab marked, 44px tap targets. The Arabic page has no English.
 * Expected values come from the same code the page uses, so the tests stay in sync with it.
 */

import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { summarizeShop } from "../../lib/dashboard";
import { fill, formatAsOf, formatPrice, formatQuantity, plural } from "../../lib/format";
import {
  ALL_DAYS,
  dayOf,
  daysWithSales,
  filterSales,
  newestFirst,
  saleTotal,
  summarizeWeek,
  validateSaleLines,
} from "../../lib/sales";
import { SALES_PAGE_SIZE, createSampleSalesApi } from "../../lib/sales-api";
import { sampleAsOf, sampleProducts } from "../../lib/sample-dashboard";
import { sampleProductData } from "../../lib/sample-products";
import { sampleSales } from "../../lib/sample-sales";
import { auditLayout } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;
const productsFor = (lang: "en" | "ar") => sampleProductData(dictionaries[lang] as never).products;
const namesFor = (lang: "en" | "ar") => Object.fromEntries(productsFor(lang).map((product) => [product.id, product.name]));

test.describe("rules", () => {
  test("a sale's total rounds each line to cents, then adds them up, like the database", () => {
    expect(saleTotal([{ quantity: 2, unitPrice: 2.5 }, { quantity: 1, unitPrice: 1.5 }])).toBe(6.5);
    expect(saleTotal([{ quantity: 1.5, unitPrice: 2.25 }])).toBe(3.38); // 3.375 rounds up
    expect(saleTotal([])).toBe(0);
  });

  test("the Record sale form checks each line and skips untouched ones", () => {
    const products = productsFor("en");
    expect(validateSaleLines([{ productId: "", quantity: "", unitPrice: "" }], products)).toEqual({
      errors: [{ productId: "productRequired" }],
    });

    const checked = validateSaleLines(
      [
        { productId: "croissant", quantity: "2.5", unitPrice: "2.50" }, // counted in pieces: whole numbers only
        { productId: "flour", quantity: "1.5", unitPrice: "1.20" }, // kilograms: 1.5 is fine
        { productId: "", quantity: "", unitPrice: "" }, // untouched: skipped
        { productId: "milk", quantity: "0", unitPrice: "-1" },
        { productId: "", quantity: "2", unitPrice: "" },
      ],
      products
    );
    expect(checked.errors).toEqual([
      { quantity: "wholeNumber" },
      {},
      {},
      { quantity: "quantityInvalid", unitPrice: "priceInvalid" },
      { productId: "productRequired", unitPrice: "priceRequired" },
    ]);

    // Arabic digits are read too.
    expect(validateSaleLines([{ productId: "croissant", quantity: "٢", unitPrice: "2.50" }], products)).toEqual({
      errors: null,
      items: [{ productId: "croissant", quantity: 2, unitPrice: 2.5 }],
    });
  });

  test("days are Lebanese calendar days, and search looks at the products in each sale", () => {
    expect(dayOf("2026-12-03T22:30:00Z")).toBe("2026-12-04"); // 00:30 in Beirut
    const names = namesFor("en");
    const oat = filterSales(sampleSales, "OAT milk", ALL_DAYS, names);
    expect(oat.length).toBeGreaterThan(0);
    for (const sale of oat) expect(sale.items.some((item) => item.productId === "oatMilk")).toBe(true);
    const day = daysWithSales(sampleSales)[0];
    for (const sale of filterSales(sampleSales, "", day, names)) expect(dayOf(sale.soldAt)).toBe(day);
  });

  test("the sample sales add up to the dashboard's weekly figures", () => {
    const categoryOf = Object.fromEntries(productsFor("en").map((product) => [product.id, product.categoryId]));
    const week = summarizeWeek(sampleSales, categoryOf, sampleAsOf);
    for (const product of sampleProducts) expect(week.unitsByProduct[product.id] ?? 0, product.id).toBe(product.soldLast7Days);
    expect(week.revenue).toBeCloseTo(summarizeShop(sampleProducts, sampleAsOf).soldThisWeek, 2);
    expect(sampleSales.every((sale) => new Date(sale.soldAt) <= sampleAsOf)).toBe(true);
    expect(sampleSales.some((sale) => sale.status === "void")).toBe(true);
  });

  test("the sales API: newest first, 10 per page; recording takes stock out, cancelling puts it back", async () => {
    const api = createSampleSalesApi({ sales: sampleSales, products: productsFor("en") });
    const first = await api.listSales({ page: 1, search: "", day: ALL_DAYS });
    expect(first.total).toBe(sampleSales.length);
    expect(first.items.map((sale) => sale.id)).toEqual(newestFirst(sampleSales).slice(0, SALES_PAGE_SIZE).map((sale) => sale.id));

    const stock = async () => (await api.listProducts()).find((product) => product.id === "croissant")!.quantity;
    const before = await stock();
    const sale = await api.recordSale([{ productId: "croissant", quantity: 2, unitPrice: 2.5 }], "2026-12-08T10:00:00.000Z");
    expect(sale.total).toBe(5);
    expect(sale.items[0].unitCost).toBe(0.8); // kept with the sale, for profit
    expect(await stock()).toBe(before - 2);
    expect(await api.pageOf(sale.id, { search: "", day: ALL_DAYS })).toBe(1);

    const cancelled = await api.cancelSale(sale.id, "  Wrong item ");
    expect(cancelled.status).toBe("void");
    expect(cancelled.voidReason).toBe("Wrong item");
    expect(await stock()).toBe(before);
    await expect(api.cancelSale(sale.id, "")).rejects.toThrow();
  });
});

for (const lang of languages) {
  const t = dictionaries[lang].sales;
  const appNav = dictionaries[lang].appNav;
  const names = namesFor(lang);
  const newest = newestFirst(sampleSales);

  test.describe(`${lang}: sales list`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("newest first, 10 per page, with the count and Next", async ({ page }) => {
      await page.goto(`/${lang}/sales`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.heading);
      const rail = page.getByRole("navigation", { name: appNav.label });
      await expect(rail.getByRole("link", { name: appNav.sales })).toHaveAttribute("aria-current", "page");

      const rows = page.locator("[data-testid=sale-table] tbody tr");
      await expect(rows).toHaveCount(SALES_PAGE_SIZE);
      await expect(rows.first().locator("th")).toHaveText(formatAsOf(lang, new Date(newest[0].soldAt)));
      await expect(page.getByTestId("sale-count")).toHaveText(
        fill(t.pagination.range, { from: 1, to: SALES_PAGE_SIZE, sales: plural(lang, sampleSales.length, t.count) })
      );

      await page.getByRole("button", { name: t.pagination.next }).click();
      await expect(rows.first().locator("th")).toHaveText(formatAsOf(lang, new Date(newest[SALES_PAGE_SIZE].soldAt)));
    });

    test("search by product, the no-match state, and the day filter", async ({ page }) => {
      await page.goto(`/${lang}/sales`);
      const search = page.getByLabel(t.searchLabel);

      await search.fill(names.oatMilk);
      const withOat = filterSales(sampleSales, names.oatMilk, ALL_DAYS, names).length;
      await expect(page.getByTestId("sale-count")).toContainText(plural(lang, withOat, t.count));
      for (const row of await page.locator("[data-testid=sale-table] tbody tr").all()) await expect(row).toContainText(names.oatMilk);

      await search.fill("zzz");
      await expect(page.getByText(fill(t.noMatch.title, { query: "zzz" }))).toBeVisible();
      await page.getByRole("button", { name: t.noMatch.button }).click();
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();

      const day = daysWithSales(sampleSales)[1];
      await page.getByLabel(t.dayFilterLabel, { exact: true }).selectOption(day);
      const onDay = filterSales(sampleSales, "", day, names).length;
      await expect(page.getByTestId("sale-count")).toContainText(plural(lang, onDay, t.count));
    });
  });

  test.describe(`${lang}: recording and cancelling`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("record a sale: errors, two products, the total, then it's first in the list and stock went down", async ({ page }) => {
      await page.goto(`/${lang}/sales`);
      await page.getByRole("button", { name: t.record }).first().click();
      const dialog = page.getByRole("dialog", { name: t.form.title });
      const lines = dialog.locator("fieldset");
      const product = (n: number) => lines.nth(n).getByLabel(t.form.productLabel, { exact: true });
      const quantity = (n: number) => lines.nth(n).getByLabel(t.form.quantityLabel);
      await expect(product(0)).toBeFocused();

      // Nothing picked: the error sits under the product list, and focus goes there.
      await dialog.getByRole("button", { name: t.form.submit }).click();
      await expect(dialog.getByText(t.form.errors.productRequired)).toBeVisible();
      await expect(product(0)).toBeFocused();

      // Picking a product fills in its price and a quantity of 1.
      await product(0).selectOption("croissant");
      await expect(lines.nth(0).getByLabel(t.form.priceLabel)).toHaveValue("2.50");
      await expect(quantity(0)).toHaveValue("1");

      await dialog.getByRole("button", { name: t.form.addLine }).click();
      await expect(lines).toHaveCount(2);
      await expect(product(1)).toBeFocused();
      await product(1).selectOption("milk");
      await quantity(1).fill("2.5"); // milk is counted in pieces
      await dialog.getByRole("button", { name: t.form.submit }).click();
      await expect(dialog.getByText(t.form.errors.wholeNumber)).toBeVisible();
      await expect(quantity(1)).toBeFocused();

      await quantity(1).fill("2");
      const total = formatPrice(saleTotal([{ quantity: 1, unitPrice: 2.5 }, { quantity: 2, unitPrice: 1.5 }]));
      await expect(dialog.getByText(total, { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: t.form.submit }).click();
      await expect(dialog).toBeHidden();

      const message = page.getByRole("status").getByText(fill(t.messages.recorded, { total }));
      await expect(message).toBeVisible();
      await expect(message).toBeFocused();
      const first = page.locator("[data-testid=sale-table] tbody tr").first();
      await expect(first).toContainText(names.croissant);
      await expect(first).toContainText(names.milk);
      await expect(page.getByTestId("sale-count")).toContainText(plural(lang, sampleSales.length + 1, t.count));

      // The form now shows one croissant fewer in stock.
      await page.getByRole("button", { name: t.record }).first().click();
      await product(0).selectOption("croissant");
      const croissant = productsFor(lang).find((candidate) => candidate.id === "croissant")!;
      const left = formatQuantity(lang, croissant.quantity - 1, dictionaries[lang].products.units.pcs.amount);
      await expect(dialog.getByText(fill(t.form.inStock, { quantity: left }))).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    test("cancel a sale: Enter in the reason doesn't cancel; the sale stays, marked Cancelled", async ({ page }) => {
      await page.goto(`/${lang}/sales`);
      const sale = newest.find((candidate) => candidate.status === "completed")!;
      const time = formatAsOf(lang, new Date(sale.soldAt));
      await page.getByRole("button", { name: fill(t.cancelLabel, { time }) }).first().click();

      const dialog = page.getByRole("dialog", { name: fill(t.cancelDialog.title, { time }) });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(fill(t.cancelDialog.line, { total: formatPrice(sale.total) }));
      const reason = dialog.getByLabel(t.cancelDialog.reasonLabel);
      await expect(reason).toBeFocused();
      await reason.fill("Rang up twice");
      await reason.press("Enter");
      await expect(dialog).toBeVisible();

      await dialog.getByRole("button", { name: t.cancelDialog.confirm }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("status").getByText(fill(t.messages.cancelled, { time }))).toBeFocused();

      const row = page.locator("[data-testid=sale-table] tbody tr").first();
      await expect(row).toContainText(t.cancelled);
      await expect(row).toContainText(fill(t.reason, { reason: "Rang up twice" }));
      await expect(page.getByRole("button", { name: fill(t.cancelLabel, { time }) })).toHaveCount(0);
    });
  });

  test.describe(`${lang}: sales on a phone`, () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("cards, the Sales tab marked, and it fits", async ({ page }) => {
      await page.goto(`/${lang}/sales`);
      await expect(page.getByTestId("sale-cards")).toBeVisible();
      await expect(page.getByTestId("sale-table")).toBeHidden();
      const tabs = page.getByRole("navigation", { name: appNav.label });
      await expect(tabs.getByRole("link", { name: appNav.sales })).toHaveAttribute("aria-current", "page");

      const audit = await auditLayout(page, { minTarget: 44 });
      expect(audit.pageOverflow.scrollWidth).toBe(audit.pageOverflow.clientWidth);
      expect(audit.leaking).toEqual([]);
      expect(audit.overflowingText).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
      expect(audit.smallText).toEqual([]);
      expect(audit.smallInputs).toEqual([]);
    });
  });
}

test("ar: the sales page and its Record sale modal have no English left", async ({ page }) => {
  await page.goto("/ar/sales");
  await page.getByRole("button", { name: ar.sales.record }).first().click();
  await page.getByRole("dialog").locator("fieldset select").selectOption("croissant");
  const text = await page.evaluate(() => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    // The language switcher names the other language in that language on purpose; it is marked data-i18n-ignore.
    copy.querySelectorAll("[data-i18n-ignore], script, style").forEach((element) => element.remove());
    const labels = [...copy.querySelectorAll("[aria-label],[placeholder]")].flatMap((element) => [
      element.getAttribute("aria-label") ?? "",
      element.getAttribute("placeholder") ?? "",
    ]);
    return [copy.textContent ?? "", ...labels, document.title].join("\n");
  });
  expect(text.match(/[A-Za-z]+/g) ?? []).toEqual([]);
});
