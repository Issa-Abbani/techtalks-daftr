/*
 * The Products screen (/[lang]/products, the navbar's Products tab).
 *
 * - The rules on their own: reading typed numbers (Arabic digits too), search, form checks
 *   that match the database's limits, expiry, and the products API (10 per page, duplicate
 *   names and barcodes, new categories).
 * - The list: 10 products per page, sorted by name, with Previous/Next and "11–20 of 35".
 * - Search and the category filter, alone and together, with their empty states.
 * - Adding, editing and deleting through modals: typing a new category creates it, validation,
 *   focus, messages, Escape, expiry dates.
 * - Barcodes: typed by a USB scanner (its Enter doesn't save the form), read by the camera
 *   (a simulated camera showing a drawn EAN-13 barcode) into the form and into search, made up
 *   for products without one, and printed on labels that scan back to their product.
 * - Phones: cards, 44px tap targets, and the add/edit form fits a 390x844 screen without scrolling.
 * - The Arabic page has no English.
 * Expected values come from the same code the page uses, so the tests stay in sync with it.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { asEan13, checkDigit, ean13Stripes, inStoreBarcode, inStoreNumber } from "../../lib/barcode";
import { formatDate, formatPrice } from "../../lib/format";
import {
  ALL_CATEGORIES,
  formValuesFor,
  normalizeForSearch,
  parseAmount,
  productStatus,
  todayIso,
  validateProductForm,
  type Category,
  type Product,
} from "../../lib/products";
import { PAGE_SIZE, createSampleProductsApi, pageOfProducts } from "../../lib/products-api";
import { sampleProductData } from "../../lib/sample-products";
import { auditLayout } from "./helpers";

const dictionaries = { en, ar } as const;
/** A valid EAN-13 barcode that no sample product has. */
const newBarcode = "4006381333931";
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
    const good = {
      name: "Oat milk 2L",
      sku: "",
      category: "Dairy",
      unit: "pcs",
      quantity: "12",
      reorderLevel: "4",
      expiresOn: "",
      unitCost: "2",
      unitPrice: "3.50",
    };

    expect(validateProductForm(formValuesFor(undefined, categories), { otherNames: [], categories }).errors).toEqual({
      name: "nameRequired",
      category: "categoryRequired",
      quantity: "quantityRequired",
      unitCost: "priceRequired",
      unitPrice: "priceRequired",
    });

    const result = check({});
    expect(result.errors).toBeNull();
    if (!result.errors) {
      expect(result.product).toEqual({
        name: "Oat milk 2L",
        sku: null,
        category: { id: "dairy" },
        unit: "pcs",
        quantity: 12,
        reorderLevel: 4,
        expiresOn: null,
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
    expect(check({ unit: "kg", quantity: "2.125" }).errors).toBeNull(); // numeric(12,3): 3 decimals
    expect(check({ unit: "kg", quantity: "2.1255" }).errors).toEqual({ quantity: "tooManyDecimals" });

    // The optional fields: empty reorder level and expiry mean "none"; barcodes lose spaces and
    // read Arabic digits as 0-9; dates must be real.
    const optional = check({ reorderLevel: " ", sku: " 528 000 ١٠٠٢٤ ", expiresOn: "2027-02-28" });
    expect(!optional.errors && [optional.product.reorderLevel, optional.product.sku, optional.product.expiresOn]).toEqual([
      null,
      "52800010024",
      "2027-02-28",
    ]);
    expect(check({ sku: "1".repeat(65) }).errors).toEqual({ sku: "skuTooLong" });
    expect(check({ expiresOn: "2027-02-30" }).errors).toEqual({ expiresOn: "dateInvalid" });
    expect(check({ expiresOn: "soon" }).errors).toEqual({ expiresOn: "dateInvalid" });
  });

  test("barcodes: check digits, the shop's own codes, and the stripes printed for them", () => {
    expect(checkDigit("400638133393")).toBe("1");
    expect(asEan13("4006381333931")).toBe("4006381333931");
    expect(asEan13("4006381333932")).toBeNull(); // wrong check digit: a typo or misread
    expect(asEan13("036000291452")).toBe("0036000291452"); // a UPC-A code is an EAN-13 with a 0 in front
    expect(asEan13("ABC-123")).toBeNull(); // other codes can be stored, just not printed as EAN-13

    // The shop's own codes start with 2 (GS1 keeps those for in-shop use) and carry a number.
    expect(inStoreBarcode(42)).toBe("2000000000428");
    expect(asEan13(inStoreBarcode(42))).toBe("2000000000428");
    expect(inStoreNumber("2000000000428")).toBe(42);
    expect(inStoreNumber("4006381333931")).toBeNull();

    // 95 stripes: start marker, the left digits, middle marker, the right digits, end marker.
    const stripes = ean13Stripes("4006381333931");
    expect(stripes).toHaveLength(95);
    expect([stripes.slice(0, 3), stripes.slice(45, 50), stripes.slice(92)]).toEqual(["101", "01010", "101"]);
    expect(stripes.slice(3, 10)).toBe("0001101"); // the first left digit, 0, in L code (first digit 4: L G L L G G)
    expect(stripes.slice(10, 17)).toBe("0100111"); // the second, 0, in G code
  });

  test("status: Expired after the expiry day, Low stock only with a reorder level", () => {
    const product: Product = {
      id: "p",
      name: "Yogurt",
      sku: null,
      categoryId: "dairy",
      unit: "pcs",
      quantity: 2,
      reorderLevel: 5,
      unitCost: 1,
      unitPrice: 2,
      expiresOn: "2026-12-08",
    };
    expect(productStatus(product, "2026-12-08")).toBe("low"); // still sellable on its last day
    expect(productStatus(product, "2026-12-09")).toBe("expired");
    expect(productStatus({ ...product, reorderLevel: null }, "2026-12-08")).toBe("healthy");
    expect(productStatus({ ...product, reorderLevel: null, quantity: 0 }, "2026-12-08")).toBe("out");
    expect(todayIso(new Date(2026, 11, 8, 23, 59))).toBe("2026-12-08"); // the device's own date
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

    const details = {
      name: "Frozen peas",
      sku: null,
      unit: "kg" as const,
      quantity: 3,
      reorderLevel: 1,
      expiresOn: null,
      unitCost: 1,
      unitPrice: 2,
    };
    expect(await api.saveProduct({ ...details, name: " BUTTER croissant ", category: { id: "bakery" } })).toEqual({ ok: false, error: "nameTaken" });
    // Barcodes are unique too (product_org_sku_active_key), but a product keeps its own.
    const milk = seed.products.find((p) => p.id === "milk")!;
    expect(await api.saveProduct({ ...details, sku: milk.sku, category: { id: "bakery" } })).toEqual({ ok: false, error: "skuTaken" });
    const { id, categoryId, ...milkDetails } = milk;
    expect((await api.saveProduct({ ...milkDetails, category: { id: categoryId }, quantity: 1 }, id)).ok).toBe(true);

    // New barcodes carry on after the highest of the shop's own codes, and are never handed out twice.
    const highest = Math.max(...seed.products.map((p) => (p.sku && inStoreNumber(p.sku)) || 0));
    expect(await api.newBarcode()).toBe(inStoreBarcode(highest + 1));
    expect(await api.newBarcode()).toBe(inStoreBarcode(highest + 2));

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
        await expect(row).toContainText(dict.stockStatus[productStatus(product, todayIso())]);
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

    test("barcodes and expiry: a USB scanner's Enter doesn't save, codes are unique, and the list shows both", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await page.getByRole("button", { name: t.add }).first().click();
      const dialog = page.getByRole("dialog", { name: t.form.addTitle });
      const name = lang === "en" ? "Light halloumi 200g" : "حلوم لايت 200 غ";
      // No reorder level: it's optional.
      await fillProduct(page, { name, category: categoryName("dairy"), quantity: "3", reorder: "", cost: "2", price: "3" });

      // A USB scanner types the code, then presses Enter. That must not save the form yet.
      const sku = field(page, t.form.skuLabel);
      await sku.fill(byId("milk").sku!);
      await sku.press("Enter");
      await expect(dialog).toBeVisible();
      // The milk already has this barcode, so saving is refused.
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();
      await expect(dialog.getByText(t.form.errors.skuTaken)).toBeVisible();
      await expect(sku).toBeFocused();

      await sku.fill(newBarcode);
      await field(page, t.form.expiryLabel).fill("2026-01-31"); // already past
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();
      await expect(dialog).toBeHidden();

      const row = productRows(page).filter({ hasText: name });
      await expect(row).toContainText(newBarcode);
      await expect(row).toContainText(t.expired.replace("{date}", formatDate(lang, "2026-01-31")));
      await expect(row).toContainText(dict.stockStatus.expired);
      await expect(row).toContainText("—"); // no reorder level

      // Editing starts with the barcode and date filled in.
      await row.getByRole("button", { name: t.editLabel.replace("{product}", name) }).click();
      await expect(field(page, t.form.skuLabel)).toHaveValue(newBarcode);
      await expect(field(page, t.form.expiryLabel)).toHaveValue("2026-01-31");
      await expect(field(page, t.form.reorderLabel)).toHaveValue("");
      await page.keyboard.press("Escape");

      // The barcode finds the product in search, which is what a scan into the search box does.
      await page.getByLabel(t.searchLabel, { exact: true }).fill(newBarcode);
      await expect.poll(() => rowNames(page)).toEqual([name]);
    });

    test("a product without a barcode gets one of the shop's own, and its labels print", async ({ page }) => {
      // Count print requests instead of opening the browser's print dialog.
      await page.addInitScript(() => {
        Object.assign(window, { printed: 0 });
        window.print = () => Object.assign(window, { printed: (window as unknown as { printed: number }).printed + 1 });
      });
      const printed = () => page.evaluate(() => (window as unknown as { printed: number }).printed);
      await page.goto(`/${lang}/products`);

      const bagel = byId("bagel"); // baked in the shop: no barcode yet
      expect(bagel.sku).toBeNull();
      await page.getByLabel(t.searchLabel, { exact: true }).fill(bagel.name);
      await expect.poll(() => rowNames(page)).toEqual([bagel.name]);
      const row = productRows(page).first();
      await expect(row.getByRole("button", { name: t.labels.buttonLabel.replace("{product}", bagel.name) })).toHaveCount(0);

      await row.getByRole("button", { name: t.editLabel.replace("{product}", bagel.name) }).click();
      await page.getByRole("dialog").getByRole("button", { name: t.scanner.generate }).click();
      // The next of the shop's own codes: the croissant already has number 1.
      const code = inStoreBarcode(2);
      await expect(field(page, t.form.skuLabel)).toHaveValue(code);
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitEdit }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(row).toContainText(code);

      await row.getByRole("button", { name: t.labels.buttonLabel.replace("{product}", bagel.name) }).click();
      const dialog = page.getByRole("dialog", { name: t.labels.title });
      await expect(dialog.getByRole("img", { name: code })).toBeVisible(); // the preview

      // The number of labels is checked before anything prints.
      await dialog.getByLabel(t.labels.copiesLabel, { exact: true }).fill("0");
      await dialog.getByRole("button", { name: t.labels.print }).click();
      await expect(dialog.getByText(t.labels.copiesInvalid)).toBeVisible();
      expect(await printed()).toBe(0);

      await dialog.getByLabel(t.labels.copiesLabel, { exact: true }).fill(lang === "ar" ? "٣" : "3");
      await dialog.getByLabel(t.labels.sizeLabel, { exact: true }).selectOption("sheet");
      await dialog.getByRole("button", { name: t.labels.print }).click();
      expect(await printed()).toBe(1);

      // On paper: only the 3 labels, each with the name, barcode and price. Not the page or the dialog.
      await page.emulateMedia({ media: "print" });
      const labels = page.locator("[data-print-labels] > div");
      await expect(labels).toHaveCount(3);
      for (const label of await labels.all()) {
        await expect(label).toBeVisible();
        await expect(label).toContainText(bagel.name);
        await expect(label).toContainText(formatPrice(bagel.unitPrice));
        // (The open dialog hides the rest of the page from screen readers, so find the barcode by its label.)
        await expect(label.locator(`svg[aria-label="${code}"]`)).toBeVisible();
      }
      await expect(dialog).toBeHidden();
      await expect(page.locator("#products")).toBeHidden();

      // On screen the labels stay out of sight, and they're gone once the dialog closes.
      await page.emulateMedia({ media: "screen" });
      await expect(labels.first()).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(labels).toHaveCount(0);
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
      // Room to spare on a 390x844 screen, with every field including barcode and expiry date.
      expect(size.content).toBeLessThanOrEqual(760);

      // Still Ledger's minimum: every field and button at least 44px, and fields at 16px text.
      const modalAudit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
      expect(modalAudit.smallTargets).toEqual([]);
      expect(modalAudit.smallInputs).toEqual([]);
      expect(modalAudit.overflowingText).toEqual([]);
    });
  });
}

/**
 * Replaces the camera with a canvas, like holding something up to the camera:
 * - a 13-digit code: that EAN-13 barcode, drawn from its stripes
 * - "label": whatever barcode drawing the test puts in window.cameraLabel (SVG markup), such as
 *   a label from the print dialog, so the test proves printed labels scan
 * - "denied": the camera refuses, like a person blocking it
 * Every stream handed out is kept in window.cameraStreams, so tests can check the camera was turned off.
 */
async function fakeCamera(page: Page, show: string) {
  const stripes = /^\d{13}$/.test(show) ? ean13Stripes(show) : "";
  await page.addInitScript(
    ({ show, stripes }) => {
      const streams: MediaStream[] = [];
      Object.assign(window, { cameraStreams: streams });
      navigator.mediaDevices.getUserMedia = async () => {
        if (show === "denied") throw new DOMException("Permission denied", "NotAllowedError");

        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;
        const context = canvas.getContext("2d")!;
        const label = new Image();
        if (show === "label") {
          const markup = (window as unknown as { cameraLabel: string }).cameraLabel;
          label.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
        }
        const draw = () => {
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.fillStyle = "#000";
          if (show === "label") {
            if (label.complete) context.drawImage(label, 20, 20, 600, (600 * label.height) / label.width);
          } else {
            const barWidth = 5;
            const start = (canvas.width - stripes.length * barWidth) / 2;
            [...stripes].forEach((bit, i) => bit === "1" && context.fillRect(start + i * barWidth, 60, barWidth, 240));
          }
        };
        draw();
        setInterval(draw, 100); // a camera keeps sending frames
        const stream = canvas.captureStream(10);
        streams.push(stream);
        return stream;
      };
    },
    { show, stripes }
  );
}

test.describe("scanning with the camera", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  const t = en.products;
  const camerasOff = (page: Page) =>
    page.evaluate(() =>
      (window as unknown as { cameraStreams: MediaStream[] }).cameraStreams.every((stream) =>
        stream.getTracks().every((track) => track.readyState === "ended")
      )
    );

  test("scanning in the form fills in the barcode, closes the scanner and turns the camera off", async ({ page }) => {
    await fakeCamera(page, newBarcode);
    await page.goto("/en/products");
    await page.getByRole("button", { name: t.add }).first().click();
    const scanButton = page.getByRole("button", { name: t.scanner.button });
    await scanButton.click();

    const scanner = page.getByRole("dialog", { name: t.scanner.title });
    await expect(scanner).toBeVisible();
    await expect(scanner).toBeHidden({ timeout: 15_000 }); // closes by itself once it reads the code
    const form = page.getByRole("dialog", { name: t.form.addTitle });
    await expect(form.getByLabel(t.form.skuLabel, { exact: true })).toHaveValue(newBarcode);
    await expect(scanButton).toBeFocused();
    expect(await camerasOff(page)).toBe(true);
  });

  test("scanning into search shows the product with that barcode", async ({ page }) => {
    const milk = sampleProductData(en as never).products.find((p) => p.id === "milk")!;
    await fakeCamera(page, milk.sku!);
    await page.goto("/en/products");
    await page.getByRole("button", { name: t.scanner.searchButton }).click();
    await expect(page.getByRole("dialog", { name: t.scanner.title })).toBeHidden({ timeout: 15_000 });
    await expect(page.getByLabel(t.searchLabel, { exact: true })).toHaveValue(milk.sku!);
    await expect.poll(() => rowNames(page)).toEqual([milk.name]);
    expect(await camerasOff(page)).toBe(true);
  });

  test("a printed label scans back to its product", async ({ page }) => {
    const croissant = sampleProductData(en as never).products.find((p) => p.id === "croissant")!;
    await fakeCamera(page, "label");
    await page.goto("/en/products");
    const search = page.getByLabel(t.searchLabel, { exact: true });
    await search.fill(croissant.name);
    await page.getByRole("button", { name: t.labels.buttonLabel.replace("{product}", croissant.name) }).click();

    // Hold the label's barcode (exactly as drawn for printing) up to the camera.
    const label = await page
      .getByRole("dialog", { name: t.labels.title })
      .getByRole("img", { name: croissant.sku! })
      .evaluate((svg) => new XMLSerializer().serializeToString(svg));
    await page.evaluate((markup) => Object.assign(window, { cameraLabel: markup }), label);
    await page.keyboard.press("Escape");
    await search.fill("");

    await page.getByRole("button", { name: t.scanner.searchButton }).click();
    await expect(page.getByRole("dialog", { name: t.scanner.title })).toBeHidden({ timeout: 15_000 });
    await expect(search).toHaveValue(croissant.sku!);
    await expect.poll(() => rowNames(page)).toEqual([croissant.name]);
  });

  test("a blocked camera says how to fix it, and Cancel closes the scanner", async ({ page }) => {
    await fakeCamera(page, "denied");
    await page.goto("/en/products");
    const scanButton = page.getByRole("button", { name: t.scanner.searchButton });
    await scanButton.click();
    const scanner = page.getByRole("dialog", { name: t.scanner.title });
    await expect(scanner.getByRole("status")).toHaveText(t.scanner.denied);
    await scanner.getByRole("button", { name: t.scanner.cancel }).click();
    await expect(scanner).toBeHidden();
    await expect(scanButton).toBeFocused();
  });
});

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
