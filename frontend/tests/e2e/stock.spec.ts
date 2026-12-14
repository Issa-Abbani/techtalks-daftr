/*
 * Stock changes (/[lang]/products/stock, inside Products).
 *
 * - The rules on their own: what the "Record a change" form accepts (whole units, decimals,
 *   a correction that changes nothing), and the API (stock moves with each change, the history
 *   is newest first, 10 a page, filtered by type and product, and leaves with its product).
 * - The page: reached from Products, the history with search, type filter and pages, recording
 *   a delivery and a correction with the preview of the new stock, and Products showing it.
 * - Phones: the page and the form fit, with 44px tap targets. The Arabic page has no English.
 * Expected values come from the same code the page uses, so the tests stay in sync with it.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { fill, formatQuantity, plural } from "../../lib/format";
import { ALL_CATEGORIES, type Product } from "../../lib/products";
import { PAGE_SIZE, createSampleProductsApi, pageOfStockChanges } from "../../lib/products-api";
import { sampleProductData } from "../../lib/sample-products";
import { ALL_TYPES, validateStockChange, type StockFormValues } from "../../lib/stock";
import { auditLayout, choose } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;
const seedFor = (lang: "en" | "ar") => sampleProductData(dictionaries[lang] as never);

test.describe("rules", () => {
  const { products } = seedFor("en");
  const check = (values: Partial<StockFormValues>) =>
    validateStockChange({ productId: "milk", kind: "restock", quantity: "", reason: "", ...values }, products);

  test("the form needs a product and a sensible quantity for its unit", () => {
    expect(check({ productId: "" })).toEqual({ errors: { productId: "productRequired", quantity: "quantityRequired" } });
    expect(check({ quantity: "abc" })).toEqual({ errors: { quantity: "quantityInvalid" } });
    expect(check({ quantity: "-3" })).toEqual({ errors: { quantity: "quantityInvalid" } }); // the type says which way
    expect(check({ quantity: "0" })).toEqual({ errors: { quantity: "quantityZero" } });
    expect(check({ quantity: "2.5" })).toEqual({ errors: { quantity: "quantityWhole" } }); // milk is counted in pieces
    expect(check({ productId: "flour", quantity: "2.5" })).toMatchObject({ change: { quantityDelta: 2.5 } }); // flour in kg
    expect(check({ productId: "flour", quantity: "1.2345" })).toEqual({ errors: { quantity: "quantityDecimals" } });
    expect(check({ quantity: "1000000000" })).toEqual({ errors: { quantity: "quantityTooBig" } });
  });

  test("a delivery adds, waste takes away, a correction sets the shelf count", () => {
    const milk = products.find((p) => p.id === "milk")!;
    expect(check({ quantity: "٢٤", reason: "  Weekly delivery  " })).toEqual({
      change: { productId: "milk", type: "restock", quantityDelta: 24, reason: "Weekly delivery" },
    });
    expect(check({ kind: "waste", quantity: "3" })).toEqual({
      change: { productId: "milk", type: "waste", quantityDelta: -3, reason: null },
    });
    expect(check({ kind: "adjustment", quantity: String(milk.quantity - 2) })).toMatchObject({ change: { quantityDelta: -2 } });
    // Counting what's already recorded changes nothing; a correction to 0 is fine.
    expect(check({ kind: "adjustment", quantity: String(milk.quantity) })).toEqual({ errors: { quantity: "countUnchanged" } });
    expect(check({ kind: "adjustment", quantity: "0" })).toMatchObject({ change: { quantityDelta: -milk.quantity } });
  });

  test("the API moves stock with each change and keeps a history, newest first, 10 a page", async () => {
    const seed = seedFor("en");
    const api = createSampleProductsApi(seed, "en");
    const history = seed.stockChanges!;
    expect(history.length).toBeGreaterThan(PAGE_SIZE); // two pages to browse

    const first = await api.listStockChanges({ page: 1, search: "", type: ALL_TYPES });
    expect(first).toMatchObject({ total: history.length, pageCount: 2 });
    const times = first.items.map((change) => change.at);
    expect(times).toEqual([...times].sort().reverse());

    // Filters: by type, and by product name or barcode, like the Products search.
    const waste = await api.listStockChanges({ page: 1, search: "", type: "waste" });
    expect(waste.items.every((change) => change.type === "waste")).toBe(true);
    expect(waste.total).toBe(history.filter((change) => change.type === "waste").length);
    const milk = seed.products.find((p) => p.id === "milk")!;
    const milkChanges = history.filter((change) => change.productId === "milk").length;
    for (const search of [milk.name.toUpperCase(), milk.sku!]) {
      const result = await api.listStockChanges({ page: 1, search, type: ALL_TYPES });
      expect(result.total).toBe(milkChanges);
      expect(result.items.every((change) => change.productId === "milk")).toBe(true);
    }

    // Recording changes the stock (it may go below 0, like in the database) and goes first in the history.
    const result = await api.adjustStock({ productId: "milk", type: "waste", quantityDelta: -(milk.quantity + 2), reason: null });
    expect(result).toMatchObject({ ok: true, product: { quantity: -2 } });
    expect((await api.listStockChanges({ page: 1, search: "", type: ALL_TYPES })).items[0]).toMatchObject({ productId: "milk", quantityDelta: -(milk.quantity + 2) });
    expect((await api.listProducts({ page: 1, search: milk.name, categoryId: ALL_CATEGORIES })).items[0].quantity).toBe(-2);

    // A deleted product: no new changes, and its history goes with it.
    await api.deleteProducts(["milk"]);
    expect(await api.adjustStock({ productId: "milk", type: "restock", quantityDelta: 1, reason: null })).toEqual({ ok: false, error: "productGone" });
    expect((await api.listStockChanges({ page: 1, search: "", type: ALL_TYPES })).items.some((change) => change.productId === "milk")).toBe(false);
  });
});

for (const lang of languages) {
  const dict = dictionaries[lang];
  const t = dict.stock;
  const seed = seedFor(lang);
  const history = seed.stockChanges!;
  const byId = (id: string) => seed.products.find((p) => p.id === id) as Product;
  const amount = (product: Product, n: number) => formatQuantity(lang, n, dict.products.units[product.unit].amount);
  const rows = (page: Page) => page.getByTestId("stock-rows").getByRole("listitem");
  const pager = (page: Page) => page.getByRole("navigation", { name: dict.products.pagination.label });
  const field = (page: Page, label: string) => page.getByRole("dialog").getByLabel(label, { exact: true });
  /** The product names on a page of the history, worked out by the same code the page uses. */
  const expectedNames = (pageNumber: number, type: string = ALL_TYPES) =>
    pageOfStockChanges(history, seed.products, { page: pageNumber, search: "", type: type as never }).items.map((change) => byId(change.productId).name);
  const rowNames = (page: Page) => rows(page).evaluateAll((items) => items.map((item) => (item.querySelector("p") as HTMLElement).innerText.trim()));

  test.describe(`${lang}: stock changes on a wide screen`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("Products links here; the history shows the newest changes, 10 a page", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await page.getByRole("link", { name: t.link, exact: true }).click();
      await expect(page).toHaveURL(`/${lang}/products/stock`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.heading);
      // It's part of Products: that tab stays the current one.
      const nav = page.getByRole("navigation", { name: dict.appNav.label });
      await expect(nav.getByRole("link", { name: dict.appNav.products, exact: true })).toHaveAttribute("aria-current", "page");

      await expect.poll(() => rowNames(page)).toEqual(expectedNames(1));
      await expect(page.getByTestId("stock-count")).toHaveText(
        fill(t.range, { from: 1, to: PAGE_SIZE, changes: plural(lang, history.length, t.count) })
      );
      // Each row says what happened, how much, and why.
      const newest = pageOfStockChanges(history, seed.products, { page: 1, search: "", type: ALL_TYPES }).items[0];
      await expect(rows(page).first()).toContainText(t.types[newest.type]);
      await expect(rows(page).first()).toContainText(fill(t.added, { quantity: amount(byId(newest.productId), newest.quantityDelta) }));
      if (newest.reason) await expect(rows(page).first()).toContainText(newest.reason);

      await pager(page).getByRole("button", { name: dict.products.pagination.next }).click();
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(2));

      await page.getByRole("navigation", { name: dict.common.breadcrumb }).getByRole("link", { name: dict.products.heading }).click();
      await expect(page).toHaveURL(`/${lang}/products`);
    });

    test("the type filter and search narrow the history; no match offers to show everything", async ({ page }) => {
      await page.goto(`/${lang}/products/stock`);
      await choose(page, page.getByLabel(t.typeFilterLabel, { exact: true }), t.types.waste);
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(1, "waste"));
      for (const row of await rows(page).all()) await expect(row).toContainText(t.types.waste);

      const search = page.getByLabel(t.searchLabel, { exact: true });
      await search.fill("zzzz");
      await expect(page.getByText(t.noMatch.title)).toBeVisible();
      await page.getByRole("button", { name: t.noMatch.button }).click();
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();
      await expect(page.getByLabel(t.typeFilterLabel, { exact: true })).toHaveText(t.allTypes);
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(1));
    });

    test("recording: the form checks itself, previews the new stock, and Products shows the change", async ({ page }) => {
      await page.goto(`/${lang}/products/stock`);
      const record = page.getByRole("button", { name: t.record });
      await record.click();
      const dialog = page.getByRole("dialog", { name: t.form.title });
      await expect(field(page, t.form.productLabel)).toBeFocused(); // the first field

      await dialog.getByRole("button", { name: t.form.save }).click();
      await expect(dialog.getByText(t.form.errors.productRequired)).toBeVisible();
      await expect(dialog.getByText(t.form.errors.quantityRequired)).toBeVisible();
      await expect(field(page, t.form.productLabel)).toBeFocused();

      const milk = byId("milk");
      await choose(page, field(page, t.form.productLabel), milk.name);
      await expect(dialog.getByText(fill(t.form.inStock, { quantity: amount(milk, milk.quantity) }))).toBeVisible();
      const quantity = field(page, t.form.quantityLabels.restock);
      await quantity.fill("2.5");
      await dialog.getByRole("button", { name: t.form.save }).click();
      await expect(dialog.getByText(t.form.errors.quantityWhole)).toBeVisible();
      await expect(quantity).toBeFocused();

      await quantity.fill(lang === "ar" ? "٢٤" : "24");
      const after = milk.quantity + 24;
      await expect(dialog.getByText(fill(t.form.after, { from: amount(milk, milk.quantity), to: amount(milk, after) }))).toBeVisible();
      const reason = lang === "en" ? "Extra crates for the weekend" : "صناديق إضافية لعطلة نهاية الأسبوع";
      await field(page, `${t.form.reasonLabel} ${t.form.optional}`).fill(reason);
      await dialog.getByRole("button", { name: t.form.save }).click();

      await expect(dialog).toBeHidden();
      await expect(page.getByRole("status").getByText(fill(t.saved, { product: milk.name, quantity: amount(milk, after) }))).toBeFocused();
      await expect(rows(page).first()).toContainText(milk.name);
      await expect(rows(page).first()).toContainText(fill(t.added, { quantity: amount(milk, 24) }));
      await expect(rows(page).first()).toContainText(reason);

      // A correction: the shelf count sets the stock. The same number as recorded changes nothing.
      await record.click();
      await choose(page, field(page, t.form.productLabel), milk.name);
      await choose(page, field(page, t.form.kindLabel), t.form.kinds.adjustment);
      const counted = field(page, t.form.quantityLabels.adjustment);
      await counted.fill(String(after));
      await dialog.getByRole("button", { name: t.form.save }).click();
      await expect(dialog.getByText(t.form.errors.countUnchanged)).toBeVisible();
      await counted.fill(String(after - 4));
      await counted.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(rows(page).first()).toContainText(t.types.adjustment);
      await expect(rows(page).first()).toContainText(fill(t.removed, { quantity: amount(milk, 4) }));

      // Products shows the new stock (moving inside the app keeps the shop's changes).
      await page.getByRole("navigation", { name: dict.common.breadcrumb }).getByRole("link", { name: dict.products.heading }).click();
      await page.getByLabel(dict.products.searchLabel, { exact: true }).fill(milk.name);
      const row = page.locator('[data-testid="product-table"] tbody tr:visible').filter({ hasText: milk.name }).first();
      await expect(row).toContainText(amount(milk, after - 4));
    });

    test("a delivery offers the last one's quantity, and an unfinished change can be continued after a reload", async ({ page }) => {
      const milk = byId("milk");
      const last = pageOfStockChanges(history, seed.products, { page: 1, search: "", type: "restock", productId: "milk" }).items[0];
      await page.goto(`/${lang}/products/stock`);
      await page.getByRole("button", { name: t.record }).click();
      await choose(page, field(page, t.form.productLabel), milk.name);
      const dialog = page.getByRole("dialog");
      const same = dialog.getByRole("button", { name: fill(t.form.sameAsLast, { quantity: amount(milk, last.quantityDelta) }) });
      await same.click();
      await expect(field(page, t.form.quantityLabels.restock)).toHaveValue(String(last.quantityDelta));
      await expect(same).toHaveCount(0);

      await page.reload();
      await page.getByRole("button", { name: t.record }).click();
      const draft = page.getByTestId("draft");
      await expect(draft).toContainText(t.form.draft);
      await draft.getByRole("button", { name: dict.common.draft.continue }).click();
      await expect(field(page, t.form.productLabel)).toHaveText(milk.name);
      await expect(field(page, t.form.quantityLabels.restock)).toHaveValue(String(last.quantityDelta));
      await dialog.getByRole("button", { name: t.form.save }).click();
      await expect(dialog).toHaveCount(0);
      // Saved: nothing left to continue.
      await page.getByRole("button", { name: t.record }).click();
      await expect(field(page, t.form.productLabel)).toHaveText(t.form.productPlaceholder);
      await expect(draft).toHaveCount(0);
    });

    test("Escape closes the form without recording anything, back on the button", async ({ page }) => {
      await page.goto(`/${lang}/products/stock`);
      const record = page.getByRole("button", { name: t.record });
      await record.click();
      await choose(page, field(page, t.form.productLabel), byId("milk").name);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(record).toBeFocused();
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(1));
      // Opening again offers the unfinished one; the form itself starts empty.
      await record.click();
      await expect(page.getByTestId("draft")).toBeVisible();
      await expect(field(page, t.form.productLabel)).toHaveText(t.form.productPlaceholder);
    });
  });

  test.describe(`${lang}: stock changes on a phone`, () => {
    test("the page and the form fit small phones, with 44px tap targets", async ({ page }) => {
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(`/${lang}/products/stock`);
        await expect(rows(page)).toHaveCount(PAGE_SIZE);
        const audit = await auditLayout(page, { minTarget: 44 });
        expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
        expect(audit.leaking).toEqual([]);
        expect(audit.smallTargets).toEqual([]);
        expect(audit.overflowingText).toEqual([]);

        // The form, with its errors showing.
        await page.getByRole("button", { name: t.record }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("button", { name: t.form.save }).click();
        await dialog.evaluate((element) => Promise.allSettled(element.getAnimations({ subtree: true }).map((a) => a.finished)));
        const modal = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
        expect(modal.leaking).toEqual([]);
        expect(modal.smallTargets).toEqual([]);
        expect(modal.smallInputs).toEqual([]);
        expect(modal.overflowingText).toEqual([]);
      }
    });
  });
}

test("the Arabic stock page and its form have no English left", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/ar/products/stock");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const englishWords = () =>
    page.evaluate(() => {
      const copy = document.body.cloneNode(true) as HTMLElement;
      copy.querySelectorAll("[data-i18n-ignore], script, style").forEach((element) => element.remove());
      const labels = [...copy.querySelectorAll("[aria-label],[placeholder],[title]")].flatMap((element) =>
        ["aria-label", "placeholder", "title"].map((name) => element.getAttribute(name) ?? "")
      );
      return [copy.textContent ?? "", ...labels, document.title].join(" ").match(/[A-Za-z]{2,}/g) ?? [];
    });

  expect(await englishWords()).toEqual([]);
  await page.getByRole("button", { name: ar.stock.record }).click();
  await page.getByRole("dialog").getByRole("button", { name: ar.stock.form.save }).click();
  await expect(page.getByRole("dialog").getByText(ar.stock.form.errors.productRequired)).toBeVisible();
  expect(await englishWords()).toEqual([]);
});
