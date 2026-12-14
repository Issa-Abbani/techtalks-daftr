/*
 * The Sales screen (/[lang]/sales, the navbar's Sales tab).
 *
 * - The rules on their own: sale totals, the sale line checks, Lebanese calendar days, search,
 *   the sales API (10 per page, stock going down and back up, product search), the checkout
 *   (scanning, + and −, barcodes, the sale time), and that the sample sales add up to the
 *   dashboard's weekly figures.
 * - The list: newest first, 10 per page, "1–10 of 219 sales", Next.
 * - Search by product and the day filter, with the "no match" state.
 * - Recording a sale on the New sale page (/[lang]/sales/new): scanning a barcode twice, an
 *   unknown code, search and pick, errors, the total, the message, the new sale first in the
 *   list, and the stock it took. Cancelling a sale: Enter in the reason doesn't cancel; the sale
 *   stays in the list, marked Cancelled.
 * - Phones: cards, the Sales tab marked, 44px tap targets. The Arabic pages have no English.
 * Expected values come from the same code the page uses, so the tests stay in sync with it.
 */

import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { summarizeShop } from "../../lib/dashboard";
import { fill, formatAsOf, formatDay, formatPrice, formatQuantity, plural } from "../../lib/format";
import { sortByName } from "../../lib/products";
import {
  ALL_DAYS,
  addToSale,
  bestSellers,
  changeFor,
  checkSaleTime,
  dateTimeValue,
  dayOf,
  daysWithSales,
  filterSales,
  likelyPayments,
  newestFirst,
  priceText,
  productWithCode,
  saleTotal,
  stepQuantity,
  summarizeWeek,
  validateSaleLines,
} from "../../lib/sales";
import { BEST_SELLERS, PRODUCT_MATCHES, SALES_PAGE_SIZE, createSampleSalesApi } from "../../lib/sales-api";
import { sampleAsOf, sampleProducts } from "../../lib/sample-dashboard";
import { sampleProductData } from "../../lib/sample-products";
import { sampleSales } from "../../lib/sample-sales";
import { auditLayout, choose } from "./helpers";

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

  test("a sale's lines are checked one by one, and untouched ones skipped", () => {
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
    const api = createSampleSalesApi({ sales: sampleSales, products: productsFor("en") }, "en");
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

  test("the checkout: scanning adds 1, a new product goes on top, + and − never go below 1", () => {
    const products = productsFor("en");
    const croissant = products.find((product) => product.id === "croissant")!;
    const milk = products.find((product) => product.id === "milk")!;

    let lines = addToSale([], croissant);
    expect(lines).toEqual([{ productId: "croissant", quantity: "1", unitPrice: priceText(croissant.unitPrice) }]);
    lines = addToSale(lines, milk);
    expect(lines.map((line) => line.productId)).toEqual(["milk", "croissant"]);
    lines = addToSale(lines, croissant); // scanned again: 2, and it keeps its place
    expect(lines.map((line) => [line.productId, line.quantity])).toEqual([["milk", "1"], ["croissant", "2"]]);

    expect(priceText(2.5)).toBe("2.50");
    expect(priceText(3)).toBe("3");
    expect(stepQuantity("1.5", 1)).toBe("2.5");
    expect(stepQuantity("0.1", 1)).toBe("1.1");
    expect(stepQuantity("1", -1)).toBe("1");
    expect(stepQuantity("abc", 1)).toBe("1");
  });

  test("the checkout: a scanned code must be a product's whole barcode", async () => {
    const products = productsFor("en");
    const water = products.find((product) => product.id === "water")!;
    expect(productWithCode(products, ` ${water.sku} `)).toBe(water);
    expect(productWithCode(products, water.sku!.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]))).toBe(water);
    expect(productWithCode(products, water.sku!.slice(0, 6))).toBeUndefined();
    expect(productWithCode(products, "")).toBeUndefined();

    // Search finds the shop's own products by name or barcode, a few at a time, sorted by name.
    const api = createSampleSalesApi({ sales: sampleSales, products }, "en");
    expect(await api.findProducts("   ")).toEqual([]);
    expect((await api.findProducts(water.sku!)).map((product) => product.id)).toEqual(["water"]);
    const milks = await api.findProducts("MILK");
    expect(milks.length).toBeGreaterThan(1);
    expect(milks.length).toBeLessThanOrEqual(PRODUCT_MATCHES);
    expect(milks.map((product) => product.name)).toEqual(sortByName(milks, "en").map((product) => product.name));
  });

  test("the checkout: best sellers, likely payments and the change", () => {
    const popular = bestSellers(sampleSales, productsFor("en"), BEST_SELLERS);
    const timesSold = (id: string) =>
      sampleSales.filter((sale) => sale.status === "completed" && sale.items.some((item) => item.productId === id)).length;
    expect(popular.length).toBeLessThanOrEqual(BEST_SELLERS);
    for (const [i, product] of popular.slice(1).entries()) expect(timesSold(popular[i].id)).toBeGreaterThanOrEqual(timesSold(product.id));

    expect(likelyPayments(8.5)).toEqual([10, 20, 50]);
    expect(likelyPayments(23)).toEqual([25, 30, 40]);
    expect(likelyPayments(20)).toEqual([50, 100]);
    expect(likelyPayments(0)).toEqual([]);
    expect(changeFor("20", 8.3)).toBe(11.7);
    expect(changeFor("٢٠", 8.5)).toBe(11.5);
    expect(changeFor("5", 8.5)).toBe(-3.5);
    expect(changeFor("", 8.5)).toBeNull();
  });

  test("the checkout: a changed sale time can't be empty or in the future", () => {
    const now = new Date(2026, 11, 11, 9, 30, 45); // 11 Dec 2026, 09:30:45 on the phone
    expect(dateTimeValue(now)).toBe("2026-12-11T09:30");
    expect(checkSaleTime("", now)).toEqual({ error: "timeRequired" });
    expect(checkSaleTime("2026-12-11T09:31", now)).toEqual({ error: "timeFuture" });
    expect(checkSaleTime("2026-12-11T09:30", now)).toEqual({ error: null, soldAt: new Date(2026, 11, 11, 9, 30).toISOString() });
    expect(checkSaleTime("2026-12-10T18:05", now).error).toBeNull();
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
      await choose(page, page.getByLabel(t.dayFilterLabel, { exact: true }), formatDay(lang, day));
      const onDay = filterSales(sampleSales, "", day, names).length;
      await expect(page.getByTestId("sale-count")).toContainText(plural(lang, onDay, t.count));
    });
  });

  test.describe(`${lang}: recording and cancelling`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("record a sale on the New sale page: scan, search, errors, then it's first in the list and stock went down", async ({ page }) => {
      const c = t.checkout;
      const pcs = dictionaries[lang].products.units.pcs.amount;
      const water = productsFor(lang).find((candidate) => candidate.id === "water")!;
      const croissant = productsFor(lang).find((candidate) => candidate.id === "croissant")!;

      await page.goto(`/${lang}/sales`);
      await page.getByRole("link", { name: t.record }).first().click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/sales/new$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(c.heading);
      const finder = page.getByRole("combobox", { name: c.finderLabel });
      await expect(finder).toBeFocused();
      const submit = page.getByRole("button", { name: c.submit });
      const lines = page.locator("[data-line]");
      const quantity = (name: string) => page.getByLabel(fill(c.quantityLabel, { product: name }), { exact: true });

      // An empty sale: the error sits under the scan box, and focus goes there.
      await submit.click();
      await expect(page.getByText(c.errors.saleEmpty)).toBeVisible();
      await expect(finder).toBeFocused();

      // A scanner types the barcode, then Enter. Two quick scans of the same product make 2.
      await finder.fill(water.sku!);
      await finder.press("Enter");
      await finder.fill(water.sku!);
      await finder.press("Enter");
      await expect(lines).toHaveCount(1);
      await expect(quantity(water.name)).toHaveValue("2");
      await expect(page.getByText(fill(c.added, { product: water.name, quantity: formatQuantity(lang, 2, pcs) }))).toBeVisible();
      await expect(finder).toHaveValue("");

      // A code that isn't one of the shop's products: nothing is added, and the code stays to check.
      await finder.fill("0000000000000");
      await finder.press("Enter");
      await expect(page.getByText(fill(c.errors.noProduct, { query: "0000000000000" }))).toBeVisible();
      await expect(finder).toHaveValue("0000000000000");
      await expect(lines).toHaveCount(1);

      // Search by name and pick from the list: the new product goes on top, at its usual price.
      await finder.fill(croissant.name);
      await page.getByRole("option").filter({ hasText: croissant.name }).click();
      await expect(lines.first()).toHaveAttribute("data-line", "croissant");
      await expect(page.getByLabel(fill(c.priceLabel, { product: croissant.name }))).toHaveValue(priceText(croissant.unitPrice));

      // Croissants are counted in pieces, and a sale can't be in the future.
      await quantity(croissant.name).fill("1.5");
      await page.getByRole("button", { name: c.changeTime }).click();
      const time = page.getByLabel(c.timeLabel, { exact: true });
      await expect(time).toBeFocused();
      await time.fill("2099-01-01T10:00");
      await submit.click();
      await expect(page.getByText(c.errors.wholeNumber)).toBeVisible();
      await expect(page.getByText(c.errors.timeFuture)).toBeVisible();
      await expect(quantity(croissant.name)).toBeFocused();
      await quantity(croissant.name).fill("2");
      await page.getByRole("button", { name: c.useNow }).click();
      await expect(page.getByRole("button", { name: c.changeTime })).toBeFocused();

      const total = formatPrice(saleTotal([{ quantity: 2, unitPrice: water.unitPrice }, { quantity: 2, unitPrice: croissant.unitPrice }]));
      await expect(page.getByTestId("sale-total")).toHaveText(total);
      // The customer hands over 20: the change shows while ringing up and once it's recorded.
      const given = formatPrice(20);
      const change = formatPrice(20 - saleTotal([{ quantity: 2, unitPrice: water.unitPrice }, { quantity: 2, unitPrice: croissant.unitPrice }]));
      await page.getByRole("button", { name: fill(c.change.paidLabel, { amount: given }) }).click();
      await expect(page.getByTestId("change")).toHaveText(fill(c.change.give, { amount: change }));
      await page.getByLabel(c.change.label).fill("1");
      await expect(page.getByTestId("change")).toContainText(c.change.short.replace("{amount}", "").trim());
      await page.getByLabel(c.change.label).fill("20");

      await submit.click();
      const recorded = page.getByRole("status").getByText(fill(t.messages.recorded, { total }));
      await expect(recorded).toBeVisible();
      await expect(page.getByTestId("change-due")).toHaveText(change);
      const newSale = page.getByRole("button", { name: c.complete.newSale });
      await expect(newSale).toBeFocused();
      // The receipt opens WhatsApp with the sale written out.
      const receipt = new URL((await page.getByRole("link", { name: c.complete.share }).getAttribute("href"))!).searchParams.get("text")!;
      expect(receipt).toContain(appNav.sampleShopName);
      expect(receipt).toContain(`${fill(t.item, { product: water.name, quantity: formatQuantity(lang, 2, pcs) })}: ${formatPrice(2 * water.unitPrice)}`);
      expect(receipt).toContain(fill(c.complete.receiptTotal, { total }));

      // Undo puts the sale back in the till as it was; recording it again works.
      await page.getByRole("button", { name: c.complete.undo }).click();
      await expect(page.getByTestId("toast")).toContainText(c.complete.undone);
      await expect(lines).toHaveCount(2);
      await expect(quantity(water.name)).toHaveValue("2");
      await expect(page.getByLabel(c.change.label)).toHaveValue("20");
      await submit.click();
      await expect(recorded).toBeVisible();

      // Scanning the next product starts the next sale by itself.
      await expect(newSale).toBeFocused();
      await page.keyboard.type(water.sku!);
      await page.keyboard.press("Enter");
      await expect(recorded).toHaveCount(0);
      await expect(lines).toHaveCount(1);
      await expect(quantity(water.name)).toHaveValue("1");
      await expect(page.getByLabel(c.change.label)).toHaveValue("");

      // Back on the list (same visit), the sale is first.
      await page.getByRole("navigation", { name: dictionaries[lang].common.breadcrumb }).getByRole("link", { name: t.heading }).click();
      const first = page.locator("[data-testid=sale-table] tbody tr").first();
      await expect(first).toContainText(names.croissant);
      await expect(first).toContainText(names.water);
      await expect(page.getByTestId("sale-count")).toContainText(plural(lang, sampleSales.length + 2, t.count)); // the undone one stays, marked Cancelled

      // And the search on the New sale page shows two croissants fewer in stock.
      await page.getByRole("link", { name: t.record }).first().click();
      await page.getByRole("combobox", { name: c.finderLabel }).fill(croissant.name);
      const left = formatQuantity(lang, croissant.quantity - 2, pcs);
      await expect(page.getByRole("option").filter({ hasText: fill(c.inStock, { quantity: left }) })).toBeVisible();
    });

    test("best sellers add with one tap, and each shows how many are in the sale", async ({ page }) => {
      const popular = bestSellers(sampleSales, productsFor(lang), BEST_SELLERS);
      await page.goto(`/${lang}/sales/new`);
      const buttons = page.getByRole("region", { name: t.checkout.bestSellers }).getByRole("button");
      await expect(buttons).toHaveCount(popular.length);
      for (const [i, product] of popular.entries()) await expect(buttons.nth(i)).toContainText(product.name);
      await expect(page.getByRole("combobox", { name: t.checkout.finderLabel })).toBeFocused(); // the page has started
      await buttons.first().click();
      await buttons.first().click();
      await expect(buttons.first()).toContainText("×2");
      await expect(page.getByLabel(fill(t.checkout.quantityLabel, { product: popular[0].name }), { exact: true })).toHaveValue("2");
      // A scanner's Enter must not press the button again: the cursor is back in the box.
      await expect(page.getByRole("combobox", { name: t.checkout.finderLabel })).toBeFocused();
    });

    test("a sale in progress survives a reload, if you want it", async ({ page }) => {
      const water = productsFor(lang).find((candidate) => candidate.id === "water")!;
      const common = dictionaries[lang].common;
      const lines = page.locator("[data-line]");
      const draft = page.getByTestId("draft");
      await page.goto(`/${lang}/sales/new?product=water`);
      await expect(lines).toHaveCount(1);
      await page.getByLabel(fill(t.checkout.quantityLabel, { product: water.name }), { exact: true }).fill("7");
      await page.reload();
      await expect(draft).toContainText(fill(t.checkout.draft, { products: plural(lang, 1, t.checkout.productCount) }));
      await expect(lines).toHaveCount(0);
      await draft.getByRole("button", { name: common.draft.continue }).click();
      await expect(draft).toHaveCount(0);
      await expect(page.getByLabel(fill(t.checkout.quantityLabel, { product: water.name }), { exact: true })).toHaveValue("7");
      // Starting fresh forgets it for good.
      await page.reload();
      await draft.getByRole("button", { name: common.draft.discard }).click();
      await expect(draft).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("combobox", { name: t.checkout.finderLabel })).toBeFocused();
      await expect(draft).toHaveCount(0);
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

test("ar: the Sales page and the New sale page have no English left", async ({ page }) => {
  const pageText = () =>
    page.evaluate(() => {
      const copy = document.body.cloneNode(true) as HTMLElement;
      // The language switcher names the other language in that language on purpose; it is marked data-i18n-ignore.
      copy.querySelectorAll("[data-i18n-ignore], script, style").forEach((element) => element.remove());
      const labels = [...copy.querySelectorAll("[aria-label],[placeholder]")].flatMap((element) => [
        element.getAttribute("aria-label") ?? "",
        element.getAttribute("placeholder") ?? "",
      ]);
      return [copy.textContent ?? "", ...labels, document.title].join("\n");
    });

  await page.goto("/ar/sales");
  expect((await pageText()).match(/[A-Za-z]+/g) ?? []).toEqual([]);

  // The New sale page with a product in it, the search list open and the time field showing.
  await page.goto("/ar/sales/new");
  const croissant = productsFor("ar").find((product) => product.id === "croissant")!;
  const finder = page.getByRole("combobox", { name: ar.sales.checkout.finderLabel });
  await expect(finder).toBeFocused();
  await finder.fill(croissant.sku!);
  await finder.press("Enter");
  await expect(page.locator("[data-line=croissant]")).toBeVisible();
  await page.getByRole("button", { name: ar.sales.checkout.changeTime }).click();
  await finder.fill(croissant.name);
  await expect(page.getByRole("option").first()).toBeVisible();
  expect((await pageText()).match(/[A-Za-z]+/g) ?? []).toEqual([]);
});

test("scans made while the New sale page is still loading are added once it starts, without reloading", async ({ page }) => {
  // Hold the page's JavaScript back, like a slow phone connection, so the scanner types into the plain HTML.
  let release: () => void = () => {};
  const scriptsHeld = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/chunks/**/*.js", async (route) => {
    await scriptsHeld;
    await route.continue();
  });
  const navigations: string[] = [];
  page.on("request", (request) => request.isNavigationRequest() && navigations.push(request.method()));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/en/sales/new", { waitUntil: "commit" });

  // Two scans (code + Enter, like a USB scanner), then a name typed without Enter.
  const box = page.locator("input[name=find]");
  for (const code of ["5280000010031", "2000000000015"]) {
    await box.fill(code);
    await box.press("Enter");
    await expect(box).toHaveValue(""); // ready for the next scan, not glued to this one
  }
  await box.pressSequentially("Bott");

  release(); // now let the page start
  await expect(page.locator("[data-line]")).toHaveCount(2, { timeout: 20_000 });
  const names = namesFor("en");
  // Added in the order they were scanned: the newest line is on top, so the croissant is first.
  await expect(page.locator("[data-line]").first()).toContainText(names.croissant);
  await expect(page.locator("[data-line]").nth(1)).toContainText(names.water);
  // The typed text stays and searches, and Enter never submitted (reloaded) the page.
  await expect(box).toHaveValue("Bott");
  await expect(page.getByRole("option", { name: new RegExp(names.water) })).toBeVisible();
  expect(navigations).toEqual(["GET"]);
});

test("the till and a completed sale fit small phones in every language, with 44px tap targets", async ({ page }) => {
  const pages = { en, ar, fr } as const;
  for (const lang of ["en", "ar", "fr"] as const) {
    const c = pages[lang].sales.checkout;
    for (const width of [280, 320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${lang}/sales/new?product=milk`);
      await expect(page.locator("[data-line]")).toHaveCount(1);
      await page.getByRole("region", { name: c.bestSellers }).getByRole("button").first().click();
      await page.getByLabel(c.change.label).fill("100");
      const problems = async () => {
        const audit = await auditLayout(page, { minTarget: 44 });
        return { ...audit, page: audit.pageOverflow.scrollWidth - audit.pageOverflow.clientWidth };
      };
      expect(await problems(), `${lang} ${width} till`).toMatchObject({ page: 0, leaking: [], overflowingText: [], smallTargets: [] });
      await page.getByRole("button", { name: c.submit }).click();
      await expect(page.getByTestId("change-due")).toBeVisible();
      expect(await problems(), `${lang} ${width} done`).toMatchObject({ page: 0, leaking: [], overflowingText: [], smallTargets: [] });
    }
  }
});
