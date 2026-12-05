/*
 * The Products screen (/[lang]/products, the navbar's Products tab).
 *
 * - The rules on their own: reading typed numbers (Arabic digits too), search, form checks,
 *   and the products API (10 per page, duplicate names, new categories).
 * - The list: 10 products per page, sorted by name, with Previous/Next and "11–20 of 35".
 * - Search and the category filter, alone and together, with their empty states.
 * - Adding, editing and deleting through modals: typing a new category creates it, validation,
 *   focus, messages, Escape.
 * - Phones: cards, 44px tap targets, and the add/edit form fits a 390x844 screen without scrolling.
 * - The Arabic page has no English.
 * Expected values come from the same code the page uses, so the tests stay in sync with it.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { formatPrice } from "../../lib/format";
import {
  ALL_CATEGORIES,
  formValuesFor,
  normalizeForSearch,
  parseAmount,
  validateProductForm,
  type Category,
  type Product,
} from "../../lib/products";
import { PAGE_SIZE, createSampleProductsApi, pageOfProducts } from "../../lib/products-api";
import { sampleAsOf } from "../../lib/sample-dashboard";
import { sampleProductData } from "../../lib/sample-products";
import { stockStatus } from "../../lib/stock-status";
import { auditLayout } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;
const seedFor = (lang: "en" | "ar") => sampleProductData(dictionaries[lang] as never);

/** The names a page of the list should show, worked out by the same code the screen uses. */
function expectedNames(lang: "en" | "ar", page: number, search = "", categoryId = ALL_CATEGORIES) {
  return pageOfProducts(seedFor(lang).products, { page, search, categoryId }, lang).items.map((p) => p.name);
}

test.describe("rules", () => {
  test("typed numbers are read the way shop owners write them", () => {
    const cases: [string, number | null][] = [
      ["12", 12],
      [" 2.5 ", 2.5],
      ["2,5", 2.5],
      ["1,200", 1200],
      ["1,200.50", 1200.5],
      ["$2.50", 2.5],
      ["١٢", 12], // Arabic-Indic digits
      ["٢٫٥", 2.5], // Arabic decimal separator
      ["۳", 3], // Persian digits
      ["0", 0],
      ["-1", null],
      ["abc", null],
      ["", null],
      ["1.2.3", null],
      ["12a", null],
    ];
    for (const [typed, expected] of cases) expect(parseAmount(typed), `"${typed}"`).toBe(expected);
  });

  test("search ignores capitals, accents, Arabic vowel marks and alef forms", () => {
    expect(normalizeForSearch("  Butter   CROISSANT ")).toBe("butter croissant");
    expect(normalizeForSearch("Crème")).toBe("creme");
    expect(normalizeForSearch("إسبريسو")).toBe(normalizeForSearch("اسبريسو"));
    expect(normalizeForSearch("حَليب")).toBe("حليب");
  });

  test("the form checks every field and works out the category from what was typed", () => {
    const categories: Category[] = [{ id: "dairy", name: "Dairy" }];
    const check = (values: Partial<ReturnType<typeof formValuesFor>>) =>
      validateProductForm({ ...good, ...values }, { otherNames: ["Butter croissant"], categories });
    const good = { name: "Oat milk 2L", category: "Dairy", unit: "pcs", quantity: "12", reorderLevel: "4", unitCost: "2", unitPrice: "3.50" };

    expect(validateProductForm(formValuesFor(undefined, categories), { otherNames: [], categories }).errors).toEqual({
      name: "nameRequired",
      category: "categoryRequired",
      quantity: "quantityRequired",
      reorderLevel: "reorderRequired",
      unitCost: "priceRequired",
      unitPrice: "priceRequired",
    });

    const result = check({});
    expect(result.errors).toBeNull();
    if (!result.errors) {
      expect(result.product).toEqual({
        name: "Oat milk 2L",
        category: { id: "dairy" },
        unit: "pcs",
        quantity: 12,
        reorderLevel: 4,
        unitCost: 2,
        unitPrice: 3.5,
      });
    }

    // An existing category matches whatever the capitals and spacing; anything else is a new one.
    const sameCategory = check({ category: "  dairy " });
    expect(!sameCategory.errors && sameCategory.product.category).toEqual({ id: "dairy" });
    const newCategory = check({ category: "Frozen   food" });
    expect(!newCategory.errors && newCategory.product.category).toEqual({ newName: "Frozen food" });

    expect(check({ name: "butter CROISSANT" }).errors).toEqual({ name: "nameTaken" });
    expect(check({ name: "x".repeat(201) }).errors).toEqual({ name: "nameTooLong" });
    expect(check({ category: "c".repeat(61) }).errors).toEqual({ category: "categoryTooLong" });
    expect(check({ quantity: "2.5" }).errors).toEqual({ quantity: "wholeNumber" }); // half a piece
    expect(check({ unit: "kg", quantity: "2.5" }).errors).toBeNull(); // half a kilo is fine
    expect(check({ unitPrice: "2.505" }).errors).toEqual({ unitPrice: "priceInvalid" });
    expect(check({ unitCost: "-1" }).errors).toEqual({ unitCost: "priceInvalid" });
    expect(check({ quantity: "1000000000" }).errors).toEqual({ quantity: "tooBig" });
    expect(check({ quantity: "١٢" }).errors).toBeNull();
  });

  test("the API returns 10 products per page and handles names and categories like the database", async () => {
    const seed = seedFor("en");
    const api = createSampleProductsApi(seed, "en");
    const total = seed.products.length;
    expect(total).toBeGreaterThan(3 * PAGE_SIZE); // enough sample products for several pages

    const first = await api.listProducts({ page: 1, search: "", categoryId: ALL_CATEGORIES });
    expect(first.items).toHaveLength(PAGE_SIZE);
    expect(first.total).toBe(total);
    expect(first.pageCount).toBe(Math.ceil(total / PAGE_SIZE));
    const last = await api.listProducts({ page: 99, search: "", categoryId: ALL_CATEGORIES });
    expect(last.page).toBe(first.pageCount); // past the end comes back as the last page
    expect(last.items).toHaveLength(total - (first.pageCount - 1) * PAGE_SIZE);

    const details = { name: "Frozen peas", unit: "kg" as const, quantity: 3, reorderLevel: 1, unitCost: 1, unitPrice: 2 };
    expect(await api.saveProduct({ ...details, name: " BUTTER croissant ", category: { id: "bakery" } })).toEqual({ ok: false, error: "nameTaken" });

    const saved = await api.saveProduct({ ...details, category: { newName: "Frozen food" } });
    expect(saved.ok && saved.newCategory?.name).toBe("Frozen food");
    // A second product typed into the same new category (different capitals) reuses it.
    const again = await api.saveProduct({ ...details, name: "Frozen corn", category: { newName: "frozen FOOD" } });
    expect(again.ok && again.newCategory).toBeUndefined();
    expect(again.ok && saved.ok && again.product.categoryId).toBe(saved.ok && saved.product.categoryId);
    expect((await api.listCategories()).map((c) => c.name)).toContain("Frozen food");
    expect((await api.listCategories()).filter((c) => c.name === "Frozen food")).toHaveLength(1);

    const frozenId = saved.ok ? saved.product.categoryId : "";
    expect(await api.pageOf(saved.ok ? saved.product.id : "", { search: "", categoryId: frozenId })).toBe(1);
    expect(await api.pageOf(saved.ok ? saved.product.id : "", { search: "zzz", categoryId: ALL_CATEGORIES })).toBeNull();
  });
});

/** The visible list: table rows on wide screens, cards on phones. */
function productRows(page: Page): Locator {
  return page.locator('[data-testid="product-table"] tbody tr:visible, [data-testid="product-cards"] > li:visible');
}

async function rowNames(page: Page) {
  return productRows(page).evaluateAll((rows) =>
    rows.map((row) => (row.querySelector("th span, p") as HTMLElement).innerText.trim())
  );
}

for (const lang of languages) {
  const dict = dictionaries[lang];
  const t = dict.products;
  const seed = seedFor(lang);
  const products = seed.products;
  const pageCount = Math.ceil(products.length / PAGE_SIZE);
  const byId = (id: string) => products.find((p) => p.id === id) as Product;
  const categoryName = (id: string) => seed.categories.find((c) => c.id === id)!.name;
  const field = (page: Page, label: string) => page.getByRole("dialog").getByLabel(label, { exact: true });
  const pageOf = (n: number) => t.pagination.pageOf.replace("{page}", String(n)).replace("{pages}", String(pageCount));
  const pager = (page: Page) => page.getByRole("navigation", { name: t.pagination.label });

  async function fillProduct(page: Page, values: { name: string; category: string; quantity: string; reorder: string; cost: string; price: string }) {
    await field(page, t.form.nameLabel).fill(values.name);
    await field(page, t.form.categoryLabel).fill(values.category);
    await field(page, t.form.quantityLabel).fill(values.quantity);
    await field(page, t.form.reorderLabel).fill(values.reorder);
    await field(page, t.form.costLabel).fill(values.cost);
    await field(page, t.form.priceLabel).fill(values.price);
  }

  test.describe(`${lang}: products on a wide screen`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("shows 10 products per page, sorted by name, with their status and price", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.heading);
      const nav = page.getByRole("navigation", { name: dict.appNav.label });
      await expect(nav.getByRole("link", { name: dict.appNav.products })).toHaveAttribute("aria-current", "page");
      await expect(page.locator("#products").getByText(dict.dashboard.sampleData, { exact: true })).toBeVisible();

      expect(await rowNames(page)).toEqual(expectedNames(lang, 1));
      await expect(productRows(page)).toHaveCount(PAGE_SIZE);
      await expect(pager(page)).toContainText(pageOf(1));
      for (const product of pageOfProducts(products, { page: 1, search: "", categoryId: ALL_CATEGORIES }, lang).items) {
        const row = productRows(page).filter({ hasText: product.name });
        await expect(row).toContainText(dict.stockStatus[stockStatus(product, sampleAsOf)]);
        await expect(row).toContainText(formatPrice(product.unitPrice));
        await expect(row).toContainText(categoryName(product.categoryId));
      }
    });

    test("Previous and Next move through the pages; the ends stay focused but do nothing", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const previous = pager(page).getByRole("button", { name: t.pagination.previous });
      const next = pager(page).getByRole("button", { name: t.pagination.next });
      await expect(previous).toHaveAttribute("aria-disabled", "true");

      for (let n = 2; n <= pageCount; n++) {
        await next.click();
        await expect(pager(page)).toContainText(pageOf(n));
        await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, n));
      }
      // The last page: Next is marked unavailable but keeps focus, and pressing it changes nothing.
      await expect(next).toHaveAttribute("aria-disabled", "true");
      await expect(next).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(pager(page)).toContainText(pageOf(pageCount));
      const lastFrom = (pageCount - 1) * PAGE_SIZE + 1;
      await expect(page.getByTestId("product-count")).toContainText(`${lastFrom}–${products.length}`);

      await previous.click();
      await expect(pager(page)).toContainText(pageOf(pageCount - 1));
    });

    test("search narrows the list from the first page, and a search with no match offers to clear it", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await pager(page).getByRole("button", { name: t.pagination.next }).click();
      await expect(pager(page)).toContainText(pageOf(2));

      const search = page.getByLabel(t.searchLabel, { exact: true });
      // The last word of the whole milk's name ("1L" / "لتر") matches several products.
      const word = byId("milk").name.split(" ").at(-1)!;
      await search.fill(word);
      const expected = expectedNames(lang, 1, word);
      expect(expected.length).toBeGreaterThan(1);
      await expect.poll(() => rowNames(page)).toEqual(expected);
      await expect(pager(page)).toHaveCount(0); // they fit on one page

      await search.fill("zzzz");
      await expect(page.getByText(t.noMatch.title.replace("{query}", "zzzz"))).toBeVisible();
      await page.getByRole("button", { name: t.noMatch.button }).click();
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, 1));
    });

    test("the category filter lists the shop's categories and works with search", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const category = page.getByLabel(t.categoryFilterLabel, { exact: true });
      const options = await category.locator("option").allInnerTexts();
      expect(options[0]).toBe(t.allCategories);
      expect(options.slice(1).sort()).toEqual(seed.categories.map((c) => c.name).sort());

      await category.selectOption("dairy");
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, 1, "", "dairy"));
      const word = byId("milk").name.split(" ")[0];
      await page.getByLabel(t.searchLabel, { exact: true }).fill(word);
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, 1, word, "dairy"));
    });

    test("adding: checks the form, then adds the product and shows the page it's on", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await page.getByRole("button", { name: t.add }).first().click();
      const dialog = page.getByRole("dialog", { name: t.form.addTitle });
      await expect(field(page, t.form.nameLabel)).toBeFocused();

      // Submitting empty shows every error and focuses the first wrong field.
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();
      await expect(dialog.getByText(t.form.errors.nameRequired)).toBeVisible();
      await expect(dialog.getByText(t.form.errors.categoryRequired)).toBeVisible();
      await expect(dialog.getByText(t.form.errors.priceRequired)).toHaveCount(2);
      await expect(field(page, t.form.nameLabel)).toBeFocused();

      // A name used by a product on another page is refused (the API sees every product).
      const lastPageName = expectedNames(lang, pageCount).at(-1)!;
      await fillProduct(page, { name: lastPageName, category: categoryName("drinks"), quantity: "1", reorder: "1", cost: "1", price: "1" });
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();
      await expect(dialog.getByText(t.form.errors.nameTaken.replace("{product}", lastPageName))).toBeVisible();
      await expect(field(page, t.form.nameLabel)).toBeFocused();

      // A good product in an existing category typed in lower case, with Arabic digits on the Arabic page.
      const name = lang === "en" ? "Green apple juice" : "عصير تفاح أخضر";
      await fillProduct(page, {
        name,
        category: lang === "en" ? categoryName("drinks").toLowerCase() : categoryName("drinks"),
        quantity: lang === "ar" ? "٠" : "0",
        reorder: lang === "ar" ? "٥" : "5",
        cost: lang === "ar" ? "١٫٥" : "1.5",
        price: "3",
      });
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();

      await expect(dialog).toBeHidden();
      const message = page.getByRole("status").getByText(t.messages.added.replace("{product}", name), { exact: true });
      await expect(message).toBeFocused();
      const row = productRows(page).filter({ hasText: name });
      await expect(row).toBeVisible(); // the list moved to the page it's on
      await expect(row).toContainText(categoryName("drinks"));
      await expect(row).toContainText(dict.stockStatus.out);
      // No new category was made: the filter still lists the same ones.
      await expect(page.getByLabel(t.categoryFilterLabel, { exact: true }).locator("option")).toHaveCount(seed.categories.length + 1);
    });

    test("typing a new category adds it, and it can be filtered by", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await page.getByRole("button", { name: t.add }).first().click();
      // The category field suggests the shop's categories.
      const suggestions = await page
        .getByRole("dialog")
        .locator("datalist option")
        .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
      expect(suggestions.sort()).toEqual(seed.categories.map((c) => c.name).sort());

      const category = lang === "en" ? "Frozen food" : "أطعمة مجمدة";
      const name = lang === "en" ? "Frozen peas" : "بازلاء مجمدة";
      await fillProduct(page, { name, category, quantity: "4", reorder: "2", cost: "1", price: "2" });
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitAdd }).click();

      await expect(page.getByRole("status")).toContainText(
        t.messages.addedWithCategory.replace("{product}", name).replace("{category}", category)
      );
      const filter = page.getByLabel(t.categoryFilterLabel, { exact: true });
      await expect(filter.locator("option", { hasText: category })).toHaveCount(1);
      await filter.selectOption({ label: category });
      await expect.poll(() => rowNames(page)).toEqual([name]);

      // Once its only product is deleted, the category stays (as in the database) and shows its own empty state.
      await productRows(page).first().getByRole("button", { name: t.deleteLabel.replace("{product}", name) }).click();
      await page.getByRole("dialog").getByRole("button", { name: t.deleteDialog.confirm }).click();
      await expect(page.getByText(t.noneInCategory.title.replace("{category}", category))).toBeVisible();
      await page.getByRole("button", { name: t.noneInCategory.button }).click();
      await expect(filter).toHaveValue(ALL_CATEGORIES);
    });

    test("editing: the form starts filled in, and saving updates the row and its status", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      // The first product on page 1, whichever it is in this language.
      const first = pageOfProducts(products, { page: 1, search: "", categoryId: ALL_CATEGORIES }, lang).items[0];
      await page.getByRole("button", { name: t.editLabel.replace("{product}", first.name) }).click();
      await expect(page.getByRole("dialog", { name: t.form.editTitle })).toBeVisible();
      await expect(field(page, t.form.nameLabel)).toHaveValue(first.name);
      await expect(field(page, t.form.categoryLabel)).toHaveValue(categoryName(first.categoryId));
      await expect(field(page, t.form.quantityLabel)).toHaveValue(String(first.quantity));

      // Its own name isn't "taken"; dropping to 0 makes it Out of stock.
      await field(page, t.form.quantityLabel).fill("0");
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitEdit }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.getByRole("status")).toContainText(t.messages.saved.replace("{product}", first.name));
      await expect(productRows(page).filter({ hasText: first.name })).toContainText(dict.stockStatus.out);
    });

    test("deleting asks first, and emptying the last page moves back a page", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const target = expectedNames(lang, 1)[0];
      const deleteButton = page.getByRole("button", { name: t.deleteLabel.replace("{product}", target) });
      await deleteButton.click();
      const dialog = page.getByRole("dialog", { name: t.deleteDialog.title.replace("{product}", target) });
      await expect(dialog.getByRole("button", { name: t.deleteDialog.cancel })).toBeFocused();
      await dialog.getByRole("button", { name: t.deleteDialog.cancel }).click();
      await expect(deleteButton).toBeFocused();

      // Go to the last page and delete everything on it.
      const next = pager(page).getByRole("button", { name: t.pagination.next });
      for (let n = 2; n <= pageCount; n++) await next.click();
      await expect(pager(page)).toContainText(pageOf(pageCount));
      const onLastPage = expectedNames(lang, pageCount);
      for (const name of onLastPage) {
        await page.getByRole("button", { name: t.deleteLabel.replace("{product}", name) }).click();
        await page.getByRole("dialog").getByRole("button", { name: t.deleteDialog.confirm }).click();
        await expect(page.getByRole("dialog")).toBeHidden();
      }
      const remaining = pageCount - 1;
      await expect(pager(page)).toContainText(t.pagination.pageOf.replace("{page}", String(remaining)).replace("{pages}", String(remaining)));
      await expect(productRows(page)).toHaveCount(PAGE_SIZE);
      await expect(page.getByRole("status")).toContainText(t.messages.deleted.replace("{product}", onLastPage.at(-1)!));
    });

    test("Escape and the X close a modal and return focus to the button that opened it", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const addButton = page.getByRole("button", { name: t.add }).first();
      await addButton.click();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(addButton).toBeFocused();

      await addButton.click();
      await page.getByRole("dialog").getByRole("button", { name: t.close }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(addButton).toBeFocused();
    });
  });

  test.describe(`${lang}: products on a phone`, () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("shows cards with pages, fits the screen and keeps 44px tap targets", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await expect(page.getByTestId("product-table")).toBeHidden();
      await expect(page.getByTestId("product-cards").locator("> li")).toHaveCount(PAGE_SIZE);

      const audit = await auditLayout(page, { minTarget: 44 });
      expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
      expect(audit.leaking).toEqual([]);
      expect(audit.smallTargets).toEqual([]);

      // Next brings the top of the list back into view (the page scrolls smoothly, so give it a moment).
      await pager(page).getByRole("button", { name: t.pagination.next }).click();
      await expect(pager(page)).toContainText(pageOf(2));
      await expect
        .poll(() => page.locator("#products").evaluate((element) => element.getBoundingClientRect().top))
        .toBeGreaterThanOrEqual(-1);
    });

    test("the add/edit form is compact: it fits a 390x844 phone without scrolling", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await page.getByRole("button", { name: t.add }).first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const size = await dialog.evaluate((element) => ({ content: element.scrollHeight, shown: element.clientHeight }));
      expect(size.content, "the form needs scrolling").toBeLessThanOrEqual(size.shown);
      expect(size.content).toBeLessThanOrEqual(700);

      // Still Ledger's minimum: every field and button at least 44px, and fields at 16px text.
      const modalAudit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
      expect(modalAudit.smallTargets).toEqual([]);
      expect(modalAudit.smallInputs).toEqual([]);
      expect(modalAudit.overflowingText).toEqual([]);
    });
  });
}

test("a search or category chosen before the page finishes loading still filters the list", async ({ page }) => {
  // Hold the page's JavaScript back, like a slow phone connection, so we act on the plain HTML first.
  let release: () => void = () => {};
  const scriptsHeld = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/chunks/**/*.js", async (route) => {
    await scriptsHeld;
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/en/products", { waitUntil: "commit" });
  await page.locator("select[name=categoryFilter]").selectOption("dairy");
  await page.locator("input[name=search]").fill("milk");

  release(); // now let the page load and take over
  await expect.poll(() => rowNames(page), { timeout: 20_000 }).toEqual(expectedNames("en", 1, "milk", "dairy"));
  await expect(page.locator("select[name=categoryFilter]")).toHaveValue("dairy");
});

test("the Arabic products page, its modals and messages have no English left", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/ar/products");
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
  await page.getByRole("button", { name: ar.products.add }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: ar.products.form.submitAdd }).click();
  expect(await englishWords()).toEqual([]);
});
