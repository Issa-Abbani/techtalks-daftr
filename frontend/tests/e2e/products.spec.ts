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

import { devices, expect, test, type Locator, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { asEan13, checkDigit, ean13Stripes, inStoreBarcode, inStoreNumber } from "../../lib/barcode";
import { fill, formatAsOf, formatDate, formatMoney, formatPrice, formatQuantity, plural } from "../../lib/format";
import {
  ALL_CATEGORIES,
  NO_CATEGORY,
  formValuesFor,
  normalizeForSearch,
  parseAmount,
  sortByName,
  productStatus,
  repriced,
  suggestedPrice,
  todayIso,
  validateCategoryName,
  validateProductForm,
  type Category,
  type Product,
} from "../../lib/products";
import { PAGE_SIZE, createSampleProductsApi, pageOfProducts } from "../../lib/products-api";
import { productWeek } from "../../lib/sales";
import { sampleAsOf } from "../../lib/sample-dashboard";
import { sampleProductData } from "../../lib/sample-products";
import { sampleSales } from "../../lib/sample-sales";
import { auditLayout, choose } from "./helpers";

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
      category: "dairy",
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
        categoryId: "dairy",
        unit: "pcs",
        quantity: 12,
        reorderLevel: 4,
        expiresOn: null,
        unitCost: 2,
        unitPrice: 3.5,
      });
    }

    // The category is picked from the list: it must be one of the shop's (not one deleted meanwhile).
    expect(check({ category: "" }).errors).toEqual({ category: "categoryRequired" });
    expect(check({ category: "deleted-category" }).errors).toEqual({ category: "categoryGone" });

    expect(check({ name: "butter CROISSANT" }).errors).toEqual({ name: "nameTaken" });
    expect(check({ name: "x".repeat(201) }).errors).toEqual({ name: "nameTooLong" });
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
    expect(await api.saveProduct({ ...details, name: " BUTTER croissant ", categoryId: "bakery" })).toEqual({ ok: false, error: "nameTaken" });
    // Barcodes are unique too (product_org_sku_active_key), but a product keeps its own.
    const milk = seed.products.find((p) => p.id === "milk")!;
    expect(await api.saveProduct({ ...details, sku: milk.sku, categoryId: "bakery" })).toEqual({ ok: false, error: "skuTaken" });
    const { id, categoryId, ...milkDetails } = milk;
    expect((await api.saveProduct({ ...milkDetails, categoryId: categoryId!, quantity: 1 }, id)).ok).toBe(true);

    // New barcodes carry on after the highest of the shop's own codes, and are never handed out twice.
    const highest = Math.max(...seed.products.map((p) => (p.sku && inStoreNumber(p.sku)) || 0));
    expect(await api.newBarcode()).toBe(inStoreBarcode(highest + 1));
    expect(await api.newBarcode()).toBe(inStoreBarcode(highest + 2));

    // Products go into categories made on the Categories page; one deleted meanwhile is refused.
    const frozen = await api.saveCategory("Frozen food");
    const frozenId = frozen.ok ? frozen.category.id : "";
    const saved = await api.saveProduct({ ...details, categoryId: frozenId });
    expect(saved.ok && saved.product.categoryId).toBe(frozenId);
    expect(await api.saveProduct({ ...details, name: "Frozen corn", categoryId: "no-such-category" })).toEqual({
      ok: false,
      error: "categoryGone",
    });

    // Counts per category, for the Categories page.
    const counts = await api.countByCategory();
    expect(counts[frozenId]).toBe(1);
    expect(counts.dairy).toBe(seed.products.filter((p) => p.categoryId === "dairy").length);
    expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(seed.products.length + 1);

    expect(await api.pageOf(saved.ok ? saved.product.id : "", { search: "", categoryId: frozenId })).toBe(1);
    expect(await api.pageOf(saved.ok ? saved.product.id : "", { search: "zzz", categoryId: ALL_CATEGORIES })).toBeNull();
  });

  test("category names: required, at most 60 characters, and never a twin of another category", () => {
    const categories: Category[] = [
      { id: "dairy", name: "Dairy" },
      { id: "cafe", name: "Café" },
    ];
    expect(validateCategoryName("   ", categories)).toEqual({ error: "required" });
    expect(validateCategoryName("x".repeat(61), categories)).toEqual({ error: "tooLong" });
    expect(validateCategoryName("  Frozen   food ", categories)).toEqual({ name: "Frozen food" });
    // Case, spacing and accents don't make a new name, and the warning names the one that exists.
    expect(validateCategoryName(" DAIRY ", categories)).toEqual({ error: "taken", existing: categories[0] });
    expect(validateCategoryName("cafe", categories)).toEqual({ error: "taken", existing: categories[1] });
    // Renaming a category may keep its own name, in other capitals too.
    expect(validateCategoryName("dairy", categories, "dairy")).toEqual({ name: "dairy" });
  });

  test("the API adds, renames and deletes categories like the database", async () => {
    const seed = seedFor("en");
    const api = createSampleProductsApi(seed, "en");
    const dairy = seed.categories.find((c) => c.id === "dairy")!;
    const bakery = seed.categories.find((c) => c.id === "bakery")!;

    const added = await api.saveCategory("Frozen food");
    expect(added.ok && added.category.name).toBe("Frozen food");
    expect(await api.saveCategory("frozen  FOOD")).toEqual({ ok: false, error: "categoryTaken", existing: added.ok && added.category });
    expect(await api.saveCategory(bakery.name, "dairy")).toEqual({ ok: false, error: "categoryTaken", existing: bakery });
    expect(await api.saveCategory("Dairy and eggs", "dairy")).toEqual({ ok: true, category: { id: "dairy", name: "Dairy and eggs" } });
    expect(await api.saveCategory("Anything", "no-such-category")).toEqual({ ok: false, error: "categoryNotFound" });
    expect((await api.listCategories()).map((c) => c.name)).toContain("Dairy and eggs");
    expect((await api.listCategories()).map((c) => c.name)).not.toContain(dairy.name);

    // Deleting keeps the products, without a category (on delete set null).
    const inDairy = seed.products.filter((p) => p.categoryId === "dairy").map((p) => p.id);
    expect(inDairy.length).toBeGreaterThan(0);
    expect(await api.deleteCategories(["dairy"])).toBe(1);
    expect(await api.deleteCategories(["dairy"])).toBe(0); // already gone
    expect((await api.listCategories()).some((c) => c.id === "dairy")).toBe(false);
    const all = await api.listProducts({ page: 1, search: "", categoryId: ALL_CATEGORIES });
    expect(all.total).toBe(seed.products.length);
    for (const id of inDairy) {
      const page = await api.pageOf(id, { search: "", categoryId: ALL_CATEGORIES });
      const items = (await api.listProducts({ page: page!, search: "", categoryId: ALL_CATEGORIES })).items;
      expect(items.find((p) => p.id === id)!.categoryId).toBeNull();
    }
    // They're found under "No category", and counted there.
    const none = await api.listProducts({ page: 1, search: "", categoryId: NO_CATEGORY });
    expect(none.items.map((p) => p.id).sort()).toEqual([...inDairy].sort());
    expect((await api.countByCategory())[NO_CATEGORY]).toBe(inDairy.length);

    // Several at once: only the ones that exist count, and all their products join No category.
    const inBakeryOrSnacks = seed.products.filter((p) => p.categoryId === "bakery" || p.categoryId === "snacks").length;
    expect(await api.deleteCategories(["bakery", "snacks", "no-such-category"])).toBe(2);
    expect((await api.countByCategory())[NO_CATEGORY]).toBe(inDairy.length + inBakeryOrSnacks);

    // Products can be deleted several at once too.
    const firstThree = (await api.listProducts({ page: 1, search: "", categoryId: ALL_CATEGORIES })).items.slice(0, 3);
    await api.deleteProducts(firstThree.map((p) => p.id));
    expect((await api.listProducts({ page: 1, search: "", categoryId: ALL_CATEGORIES })).total).toBe(seed.products.length - 3);
    for (const gone of firstThree) expect(await api.pageOf(gone.id, { search: "", categoryId: ALL_CATEGORIES })).toBeNull();
  });
});

/** The visible list: table rows on wide screens, cards on phones. */
function productRows(page: Page): Locator {
  return page.locator('[data-testid="product-table"] tbody tr:visible, [data-testid="product-cards"] > li:visible');
}

async function rowNames(page: Page) {
  return productRows(page).evaluateAll((rows) =>
    rows.map((row) => (row.querySelector("[data-product-name]") as HTMLElement).innerText.trim())
  );
}

for (const lang of languages) {
  const dict = dictionaries[lang];
  const t = dict.products;
  const seed = seedFor(lang);
  const products = seed.products;
  const pageCount = Math.ceil(products.length / PAGE_SIZE);
  const byId = (id: string) => products.find((p) => p.id === id) as Product;
  const categoryName = (id: string | null) => seed.categories.find((c) => c.id === id)!.name;
  const field = (page: Page, label: string) => page.getByRole("dialog").getByLabel(label, { exact: true });
  const pageOf = (n: number) => t.pagination.pageOf.replace("{page}", String(n)).replace("{pages}", String(pageCount));
  const pager = (page: Page) => page.getByRole("navigation", { name: t.pagination.label });

  /** The choices a dropdown offers: opens its list, reads the options, closes it again. */
  async function optionsOf(page: Page, dropdown: Locator) {
    await dropdown.click();
    const texts = await page.getByRole("option").allInnerTexts();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toBeHidden();
    return texts.map((text) => text.trim());
  }

  /** Picks a category in the product form's dropdown. */
  async function chooseCategory(page: Page, name: string) {
    await field(page, t.form.categoryLabel).click();
    await page.getByRole("option", { name, exact: true }).click();
    await expect(page.getByRole("listbox")).toBeHidden();
  }

  async function fillProduct(page: Page, values: { name: string; category: string; quantity: string; reorder: string; cost: string; price: string }) {
    await field(page, t.form.nameLabel).fill(values.name);
    await chooseCategory(page, values.category);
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
        await expect(row).toContainText(dict.stockStatus[productStatus(product, todayIso(sampleAsOf))]);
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

    test("a click made while the page is still loading counts once it has, and the list stays put", async ({ page }) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/_next/static/**/*.js", async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(`/${lang}/products`, { waitUntil: "commit" });
      const table = page.getByTestId("product-table");
      const tick = table.getByRole("checkbox").first();
      await tick.click();
      await expect(tick).not.toBeChecked(); // nothing runs yet
      const height = (await table.boundingBox())!.height;

      release();
      await expect(tick).toBeChecked();
      await expect(table.getByRole("img").first()).toBeVisible(); // the week's charts arrive last
      expect((await table.boundingBox())!.height).toBe(height);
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
      const options = await optionsOf(page, category);
      expect(options[0]).toBe(t.allCategories);
      expect(options.slice(1).sort()).toEqual(seed.categories.map((c) => c.name).sort());

      await choose(page, category, categoryName("dairy"));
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

      // A good product, with Arabic digits on the Arabic page.
      const name = lang === "en" ? "Green apple juice" : "عصير تفاح أخضر";
      await fillProduct(page, {
        name,
        category: categoryName("drinks"),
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
      // The filter still lists the same categories.
      expect(await optionsOf(page, page.getByLabel(t.categoryFilterLabel, { exact: true }))).toHaveLength(seed.categories.length + 1);
    });

    test("the category is picked from a list of the shop's categories, and must be picked", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await page.getByRole("button", { name: t.add }).first().click();
      const select = field(page, t.form.categoryLabel);
      await expect(select).toHaveRole("combobox"); // a list, not a box to type in
      await expect(select).toHaveText(t.form.categoryPlaceholder); // nothing picked yet
      // It opens a list of the shop's categories, inside the screen and as wide as the field.
      await select.click();
      const list = page.getByRole("listbox");
      await expect(list.getByRole("option")).toHaveText(sortByName(seed.categories, lang).map((c) => c.name));
      // Measure both once everything has settled. (While the list is open the rest of the page is
      // hidden from screen readers, so the field is found by its data-field-name here.)
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
      const fieldBox = (await page.locator('button[data-field-name="category"]').boundingBox())!;
      const listBox = (await list.boundingBox())!;
      expect(Math.round(listBox.width)).toBe(Math.round(fieldBox.width));
      expect(listBox.x).toBeGreaterThanOrEqual(fieldBox.x - 1);
      // Escape closes it without choosing, back on the field.
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
      await expect(select).toBeFocused();
      await expect(select).toHaveText(t.form.categoryPlaceholder);
      // The hint says where new categories are made.
      await expect(page.getByRole("dialog").getByText(t.form.categoryHint, { exact: true })).toBeVisible();

      // Saving without picking one asks for it.
      await field(page, t.form.nameLabel).fill(lang === "en" ? "Frozen peas" : "بازلاء مجمدة");
      await field(page, t.form.quantityLabel).fill("4");
      await field(page, t.form.costLabel).fill("1");
      await field(page, t.form.priceLabel).fill("2");
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitAdd }).click();
      await expect(page.getByRole("dialog").getByText(t.form.errors.categoryRequired)).toBeVisible();
      await expect(select).toBeFocused();

      // Picking one clears the error, and the product saves in it.
      await chooseCategory(page, categoryName("bakery"));
      await expect(select).toHaveText(categoryName("bakery"));
      await expect(page.getByRole("dialog").getByText(t.form.errors.categoryRequired)).toBeHidden();
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitAdd }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(productRows(page).filter({ hasText: lang === "en" ? "Frozen peas" : "بازلاء مجمدة" })).toContainText(
        categoryName("bakery")
      );
    });

    test("editing: the form starts filled in, and saving updates the row and its status", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      // The first product on page 1, whichever it is in this language.
      const first = pageOfProducts(products, { page: 1, search: "", categoryId: ALL_CATEGORIES }, lang).items[0];
      await page.getByRole("button", { name: t.editLabel.replace("{product}", first.name) }).click();
      await expect(page.getByRole("dialog", { name: t.form.editTitle })).toBeVisible();
      await expect(field(page, t.form.nameLabel)).toHaveValue(first.name);
      await expect(field(page, t.form.categoryLabel)).toHaveText(categoryName(first.categoryId));
      await expect(field(page, t.form.quantityLabel)).toHaveValue(String(first.quantity));

      // Its own name isn't "taken"; dropping to 0 makes it Out of stock.
      await field(page, t.form.quantityLabel).fill("0");
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitEdit }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.getByRole("status")).toContainText(t.messages.saved.replace("{product}", first.name));
      await expect(productRows(page).filter({ hasText: first.name })).toContainText(dict.stockStatus.out);
    });

    test("deleting one product is instant, with Undo; emptying the last page moves back a page", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const toast = page.getByTestId("toast");
      const target = expectedNames(lang, 1)[0];
      await page.getByRole("button", { name: t.deleteLabel.replace("{product}", target) }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0); // no question
      await expect(toast).toContainText(fill(t.messages.deleted, { product: target }));
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, 1).slice(1).concat(expectedNames(lang, 2)[0]));
      // Focus moved to the row that took its place, not nowhere.
      await expect.poll(() => page.evaluate(() => document.activeElement?.querySelector("[data-product-name]")?.textContent?.trim())).toBe(expectedNames(lang, 1)[1]);
      // Undo brings it back where it was.
      await toast.getByRole("button", { name: dict.common.undo }).click();
      await expect(toast).toContainText(fill(t.restored, { product: target }));
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, 1));

      // Go to the last page and delete everything on it.
      const next = pager(page).getByRole("button", { name: t.pagination.next });
      for (let n = 2; n <= pageCount; n++) await next.click();
      await expect(pager(page)).toContainText(pageOf(pageCount));
      const onLastPage = expectedNames(lang, pageCount);
      for (const name of onLastPage) {
        await page.getByRole("button", { name: t.deleteLabel.replace("{product}", name) }).click();
        await expect(toast).toContainText(fill(t.messages.deleted, { product: name }));
      }
      const remaining = pageCount - 1;
      await expect(pager(page)).toContainText(t.pagination.pageOf.replace("{page}", String(remaining)).replace("{pages}", String(remaining)));
      await expect(productRows(page)).toHaveCount(PAGE_SIZE);
    });

    test("in the table: − and + change the stock, a price changes on the spot, and each row shows its week", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const milk = byId("milk");
      await page.getByLabel(t.searchLabel, { exact: true }).fill(milk.name);
      await expect.poll(() => rowNames(page)).toEqual([milk.name]);
      const row = productRows(page).first();
      const toast = page.getByTestId("toast");
      const pcs = (n: number) => formatQuantity(lang, n, t.units.pcs.amount);

      await row.getByRole("button", { name: fill(t.quick.increase, { product: milk.name }) }).click();
      await expect(row).toContainText(pcs(milk.quantity + 1)); // at once
      await expect(toast).toContainText(fill(t.quick.changed, { product: milk.name, quantity: pcs(milk.quantity + 1) }));
      await row.getByRole("button", { name: fill(t.quick.decrease, { product: milk.name }) }).click();
      await row.getByRole("button", { name: fill(t.quick.decrease, { product: milk.name }) }).click();
      await expect(toast).toContainText(fill(t.quick.changed, { product: milk.name, quantity: pcs(milk.quantity - 1) }));
      await expect(page.getByRole("dialog")).toHaveCount(0); // and the row's edit form stayed closed

      // The price: click, type, Enter. A price that isn't one stays open, marked; Escape leaves it.
      const editPrice = row.getByRole("button", { name: fill(t.inline.editPrice, { product: milk.name }) });
      await editPrice.click();
      const input = page.getByLabel(fill(t.inline.label, { product: milk.name }), { exact: true });
      await expect(input).toBeFocused();
      await input.fill("abc");
      await input.press("Enter");
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await input.press("Escape");
      await expect(editPrice).toContainText(formatPrice(milk.unitPrice));
      await editPrice.click();
      await input.fill(lang === "ar" ? "٢٫٣" : "2.3");
      await input.press("Enter");
      await expect(toast).toContainText(fill(t.inline.saved, { product: milk.name, price: formatPrice(2.3) }));
      await expect(editPrice).toContainText(formatPrice(2.3));

      // Its week as a tiny chart, worked out from the same sales as the dashboard.
      const week = productWeek(sampleSales, "milk", sampleAsOf);
      await expect(row.getByRole("img", { name: fill(t.weekSold, { quantity: pcs(week.units) }) })).toBeVisible();
    });

    test("ticked products move to another category, change price by a percentage, and print labels together", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const toast = page.getByTestId("toast");
      const names = expectedNames(lang, 1).slice(0, 2);
      const chosen = names.map((name) => products.find((p) => p.name === name)!);
      const tick = async () => {
        for (const name of names) await page.getByRole("checkbox", { name: fill(t.selectLabel, { product: name }), exact: true }).check();
      };
      const two = plural(lang, 2, dict.dashboard.products);

      await tick();
      await page.getByRole("button", { name: t.bulk.category, exact: true }).click();
      const move = page.getByRole("dialog", { name: fill(t.bulk.categoryTitle, { products: two }) });
      await move.getByRole("button", { name: t.bulk.categorySave, exact: true }).click();
      await expect(move.getByText(t.bulk.categoryRequired)).toBeVisible();
      await choose(page, move.getByLabel(t.bulk.categoryLabel, { exact: true }), categoryName("snacks"));
      await move.getByRole("button", { name: t.bulk.categorySave, exact: true }).click();
      await expect(toast).toContainText(fill(t.bulk.moved, { products: two, category: categoryName("snacks") }));
      for (const name of names) await expect(productRows(page).filter({ hasText: name })).toContainText(categoryName("snacks"));

      await tick();
      await page.getByRole("button", { name: t.bulk.price, exact: true }).click();
      const price = page.getByRole("dialog", { name: fill(t.bulk.priceTitle, { products: two }) });
      const percent = price.getByLabel(t.bulk.percentLabel, { exact: true });
      await percent.fill("0");
      await price.getByRole("button", { name: t.bulk.priceSave, exact: true }).click();
      await expect(price.getByText(t.bulk.percentInvalid)).toBeVisible();
      await percent.fill("10");
      // The new prices show before saving.
      await expect(price.getByText(fill(t.bulk.preview, { product: chosen[0].name, from: formatPrice(chosen[0].unitPrice), to: formatPrice(repriced(chosen[0].unitPrice, 10)) }))).toBeVisible();
      await price.getByRole("button", { name: t.bulk.priceSave, exact: true }).click();
      await expect(toast).toContainText(fill(t.bulk.repriced, { products: two, percent: 10 }));
      for (const product of chosen) {
        await expect(productRows(page).filter({ hasText: product.name })).toContainText(formatPrice(repriced(product.unitPrice, 10)));
      }

      // Labels: so many of each, for every ticked product that has a printable barcode.
      await page.addInitScript(() => (window.print = () => {}));
      const printable = products.filter((p) => p.sku && asEan13(p.sku)).slice(0, 2);
      await page.goto(`/${lang}/products`);
      const onPage = expectedNames(lang, 1);
      const withBarcode = printable.filter((p) => onPage.includes(p.name));
      for (const product of withBarcode) await page.getByRole("checkbox", { name: fill(t.selectLabel, { product: product.name }), exact: true }).check();
      await page.getByRole("button", { name: t.bulk.labels, exact: true }).click();
      await page.getByRole("dialog").getByLabel(t.labels.copiesLabel, { exact: true }).fill("2");
      await page.evaluate(() => (window.print = () => {}));
      await page.getByRole("dialog").getByRole("button", { name: t.labels.print }).click();
      await page.emulateMedia({ media: "print" });
      await expect(page.locator("[data-print-labels] > div")).toHaveCount(withBarcode.length * 2);
      await page.emulateMedia({ media: "screen" });
    });

    test("ticking several products deletes them together; changing page clears the ticks", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const names = expectedNames(lang, 1);
      const selectBox = (name: string) => page.getByRole("checkbox", { name: fill(t.selectLabel, { product: name }), exact: true });
      const selectAll = page.getByRole("checkbox", { name: t.selectAll, exact: true });
      const deleteSelected = page.getByRole("button", { name: t.deleteSelected, exact: true });
      const selectedText = (n: number) => page.locator("#products").getByText(fill(t.selected, { n }), { exact: true });
      const count = (n: number) => plural(lang, n, dict.dashboard.products);
      await expect(deleteSelected).toHaveCount(0);

      // Select all ticks the 10 on this page; unticking one leaves a dash; Clear unticks the rest.
      await selectAll.check();
      await expect(selectedText(PAGE_SIZE)).toBeVisible();
      for (const name of names) await expect(selectBox(name)).toBeChecked();
      await selectBox(names[0]).uncheck();
      await expect(selectedText(PAGE_SIZE - 1)).toBeVisible();
      await expect(selectAll).toHaveJSProperty("indeterminate", true);
      await page.getByRole("button", { name: t.clearSelection, exact: true }).click();
      for (const name of names) await expect(selectBox(name)).not.toBeChecked();
      await expect(deleteSelected).toHaveCount(0);

      // Ticks belong to the page they were made on.
      await selectBox(names[0]).check();
      await pager(page).getByRole("button", { name: t.pagination.next }).click();
      await expect(pager(page)).toContainText(pageOf(2));
      await expect(deleteSelected).toHaveCount(0);
      await pager(page).getByRole("button", { name: t.pagination.previous }).click();
      await expect(selectBox(names[0])).not.toBeChecked();

      const chosen = names.slice(0, 3);
      for (const name of chosen) await selectBox(name).check();
      await expect(selectedText(3)).toBeVisible();
      await deleteSelected.click();
      const question = page.getByRole("dialog", { name: fill(t.deleteDialog.titleMany, { products: count(3) }) });
      await expect(question).toContainText(t.deleteDialog.lineMany);
      await expect(question.getByRole("button", { name: t.deleteDialog.cancel })).toBeFocused();
      await question.getByRole("button", { name: t.deleteDialog.cancel }).click();
      await expect(deleteSelected).toBeFocused();
      await expect(productRows(page)).toHaveCount(PAGE_SIZE);

      await deleteSelected.click();
      await question.getByRole("button", { name: t.deleteDialog.confirmMany }).click();
      await expect(question).toBeHidden();
      await expect(page.getByRole("status").getByText(fill(t.messages.deletedMany, { products: count(3) }), { exact: true })).toBeFocused();
      await expect(page.getByTestId("product-count")).toContainText(count(products.length - 3));
      for (const name of chosen) await expect(productRows(page).filter({ hasText: name })).toHaveCount(0);
      await expect(page.locator("#products").getByRole("checkbox", { checked: true })).toHaveCount(0);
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
      await choose(page, dialog.getByLabel(t.labels.sizeLabel, { exact: true }), t.labels.sizes.sheet);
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

    test("a product's Sales button shows its week; clicking the product anywhere edits it", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const milk = byId("milk");
      await page.getByLabel(t.searchLabel, { exact: true }).fill(milk.name);
      await expect.poll(() => rowNames(page)).toEqual([milk.name]);
      const row = productRows(page).first();

      // The product's page: the same 7 days as the dashboard, worked out by the same code.
      await row.getByRole("link", { name: fill(t.stats.buttonLabel, { product: milk.name }) }).click();
      await expect(page).toHaveURL(`/${lang}/products/milk`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(milk.name);
      const sales = page.getByRole("region", { name: t.page.sales, exact: true });
      await expect(sales).toContainText(fill(t.stats.line, { time: formatAsOf(lang, sampleAsOf) }));
      const week = productWeek(sampleSales, "milk", sampleAsOf);
      const pcs = (n: number) => formatQuantity(lang, n, t.units.pcs.amount);
      expect(week.units).toBeGreaterThan(0);
      await expect(sales).toContainText(pcs(week.units));
      await expect(sales).toContainText(formatMoney(week.revenue));
      await expect(sales).toContainText(formatMoney(week.profit));
      await expect(sales).toContainText(fill(t.stats.lasts, { days: plural(lang, Math.floor(milk.quantity / (week.units / 7)), dict.dashboard.days) }));
      // One column per day, each with its units.
      await expect(sales.getByTestId("product-daily").getByRole("listitem")).toHaveCount(7);
      for (const [index, entry] of week.byDay.entries()) {
        await expect(sales.getByTestId("product-daily").getByRole("listitem").nth(index)).toContainText(String(entry.units));
      }
      // Its latest 5 sales, newest first.
      await expect(sales.getByTestId("product-recent-sales").getByRole("listitem")).toHaveCount(5);

      // Edit opens its form here too, and the new name shows on the page and in its breadcrumb.
      await page.getByRole("button", { name: t.page.edit, exact: true }).click();
      await expect(page.getByRole("dialog", { name: t.form.editTitle })).toBeVisible();
      await field(page, t.form.nameLabel).fill(`${milk.name} 2`);
      await field(page, t.form.nameLabel).press("Enter");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${milk.name} 2`);
      const breadcrumb = page.getByRole("navigation", { name: dict.common.breadcrumb });
      await expect(breadcrumb.locator("[aria-current=page]")).toHaveText(`${milk.name} 2`);

      // A delivery recorded here is first in its stock changes.
      await page.getByRole("button", { name: t.page.restock }).click();
      await field(page, dict.stock.form.quantityLabels.restock).fill("6");
      await field(page, dict.stock.form.quantityLabels.restock).press("Enter");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByTestId("product-stock").getByRole("listitem").first()).toContainText(
        fill(dict.stock.added, { quantity: pcs(6) })
      );

      // The browser's Back returns to the list as it was: still searched for milk.
      await page.goBack();
      await expect(page.getByLabel(t.searchLabel, { exact: true })).toHaveValue(milk.name);
      await expect.poll(() => rowNames(page)).toEqual([`${milk.name} 2`]);

      // Clicking anywhere on the product (here its price) opens the form too...
      const price = row.locator("td").nth(3);
      const box = (await price.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.getByRole("dialog", { name: t.form.editTitle })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      // ...but its tick box only ticks it.
      await row.getByRole("checkbox").check();
      await expect(row.getByRole("checkbox")).toBeChecked();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("adding starts with the last choices, suggests a price, and an unfinished product can be continued", async ({ page }) => {
      const add = page.getByRole("button", { name: t.add }).first();
      const dialog = page.getByRole("dialog");
      const draft = page.getByTestId("draft");
      await page.goto(`/${lang}/products`);
      await add.click();
      await expect(draft).toHaveCount(0);
      const dairy = byId("milk").categoryId!;
      await fillProduct(page, { name: "Labneh 500g", category: categoryName(dairy), quantity: "6", reorder: "2", cost: "", price: "" });

      // The cost brings up a price at the shop's usual margin; one tap fills it in.
      const price = suggestedPrice(products, dairy, 2)!;
      expect(price).toBeGreaterThan(2);
      await field(page, t.form.costLabel).fill("2");
      await dialog.getByRole("button", { name: fill(t.form.suggestPrice, { price: formatPrice(price) }) }).click();
      await expect(field(page, t.form.priceLabel)).toHaveValue(String(price));
      await expect(field(page, t.form.priceLabel)).toBeFocused();

      // Closed by accident, then even a reload: it offers to continue, with everything as it was.
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await add.click();
      await expect(draft).toContainText(fill(t.form.draft, { product: "Labneh 500g" }));
      await draft.getByRole("button", { name: dict.common.draft.continue }).click();
      await expect(draft).toHaveCount(0);
      await expect(field(page, t.form.nameLabel)).toHaveValue("Labneh 500g");
      await expect(field(page, t.form.nameLabel)).toBeFocused();
      await expect(field(page, t.form.categoryLabel)).toContainText(categoryName(dairy));
      await expect(field(page, t.form.quantityLabel)).toHaveValue("6");
      await expect(field(page, t.form.priceLabel)).toHaveValue(String(price));
      await choose(page, field(page, t.form.unitLabel), t.units.kg.label);
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();
      await expect(dialog).toHaveCount(0);

      // The next one starts in the same category and unit, with nothing else filled in.
      await add.click();
      await expect(draft).toHaveCount(0);
      await expect(field(page, t.form.categoryLabel)).toContainText(categoryName(dairy));
      await expect(field(page, t.form.unitLabel)).toContainText(t.units.kg.label);
      await expect(field(page, t.form.nameLabel)).toHaveValue("");

      // Starting fresh forgets the unfinished one; so does Cancel.
      await field(page, t.form.nameLabel).fill("Half typed");
      await page.keyboard.press("Escape");
      await add.click();
      await draft.getByRole("button", { name: dict.common.draft.discard }).click();
      await expect(field(page, t.form.nameLabel)).toHaveValue("");
      await field(page, t.form.nameLabel).fill("Half typed");
      await dialog.getByRole("button", { name: t.form.cancel }).click();
      await add.click();
      await expect(field(page, t.form.nameLabel)).toBeVisible();
      await expect(draft).toHaveCount(0);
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

  test.describe(`${lang}: the Categories page`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });
    const c = t.categories;
    const nav = (page: Page) => page.getByRole("navigation", { name: dict.appNav.label });
    const categoryRows = (page: Page) => page.getByTestId("category-rows").getByRole("listitem");
    const categoryLink = (page: Page, name: string) =>
      page.getByTestId("category-rows").getByRole("link").filter({ has: page.getByText(name, { exact: true }) });
    const filterSelect = (page: Page) => page.getByLabel(t.categoryFilterLabel, { exact: true });
    const notice = (page: Page) => page.locator("#categories").getByRole("status");
    const count = (n: number) => plural(lang, n, dict.dashboard.products);
    const categoryCount = (n: number) => plural(lang, n, c.count);
    const inCategory = (id: string) => products.filter((p) => p.categoryId === id).length;
    const rowButton = (page: Page, label: string, name: string) =>
      page.getByRole("button", { name: fill(label, { category: name }), exact: true });
    const selectBox = (page: Page, name: string) => page.getByRole("checkbox", { name: fill(c.selectLabel, { category: name }), exact: true });
    const selectAll = (page: Page) => page.locator("#categories").getByRole("checkbox", { name: c.selectAll, exact: true });
    /** Opens the Categories page from the navbar (moving inside the app keeps its changes). */
    const goToCategories = async (page: Page) => {
      await nav(page).getByRole("link", { name: dict.appNav.categories, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(c.heading);
    };
    const goToProducts = async (page: Page) => {
      await nav(page).getByRole("link", { name: dict.appNav.products, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.heading);
    };

    test("the navbar has Categories above Products; it lists every category with its count, and a category opens its products", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const tabs = (await nav(page).getByRole("link").allInnerTexts()).map((tab) => tab.trim());
      expect(tabs).toContain(dict.appNav.categories);
      expect(tabs.indexOf(dict.appNav.categories)).toBe(tabs.indexOf(dict.appNav.products) - 1);

      await goToCategories(page);
      await expect(page).toHaveURL(`/${lang}/categories`);
      await expect(nav(page).getByRole("link", { name: dict.appNav.categories, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(nav(page).getByRole("link", { name: dict.appNav.products, exact: true })).not.toHaveAttribute("aria-current", "page");

      const sorted = sortByName(seed.categories, lang);
      await expect(categoryRows(page)).toHaveCount(sorted.length);
      for (const [index, category] of sorted.entries()) {
        const row = categoryRows(page).nth(index);
        await expect(row).toContainText(category.name);
        await expect(row).toContainText(count(inCategory(category.id)));
        await expect(row.getByRole("link").getByText(c.viewProducts, { exact: true })).toBeVisible();
        // Each row has its own Rename and Delete buttons.
        await expect(row.getByRole("button", { name: fill(c.renameLabel, { category: category.name }), exact: true })).toBeVisible();
        await expect(row.getByRole("button", { name: fill(c.deleteLabel, { category: category.name }), exact: true })).toBeVisible();
      }

      // A category opens the Products page showing just its products, and the address keeps it.
      await categoryLink(page, categoryName("dairy")).click();
      await expect(page).toHaveURL(`/${lang}/products?category=dairy`);
      await expect(filterSelect(page)).toHaveText(categoryName("dairy"));
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, 1, "", "dairy"));
      await page.reload();
      await expect(filterSelect(page)).toHaveText(categoryName("dairy"));
      await expect.poll(() => rowNames(page)).toEqual(expectedNames(lang, 1, "", "dairy"));
      // Choosing all categories takes the category out of the address.
      await choose(page, filterSelect(page), t.allCategories);
      await expect(page).toHaveURL(`/${lang}/products`);

      // An address with a category that doesn't exist shows every product.
      await page.goto(`/${lang}/products?category=no-such-category`);
      await expect(filterSelect(page)).toHaveText(t.allCategories);
      await expect(page.getByTestId("product-count")).toContainText(count(products.length));
    });

    test("Add category: a twin gets a warning; the new one is listed and can be picked for a product", async ({ page }) => {
      await page.goto(`/${lang}/categories`);
      const addButton = page.getByRole("button", { name: c.add, exact: true });
      await addButton.click();
      const dialog = page.getByRole("dialog", { name: c.add });
      const nameField = dialog.getByLabel(c.nameLabel, { exact: true });
      await expect(nameField).toBeFocused();

      await dialog.getByRole("button", { name: c.add, exact: true }).click();
      await expect(dialog.getByText(c.errors.required)).toBeVisible();
      await expect(nameField).toBeFocused();

      // A name another category has, in other capitals and spacing: warned while typing and on saving.
      const dairy = categoryName("dairy");
      const warning = fill(c.errors.taken, { category: dairy });
      await nameField.fill(`  ${dairy.toUpperCase()}  `);
      await expect(dialog.getByText(warning)).toBeVisible();
      await expect(nameField).toHaveAttribute("aria-invalid", "true");
      await nameField.press("Enter");
      await expect(dialog.getByText(warning)).toBeVisible();
      await expect(nameField).toBeFocused();

      // Cancel closes it without adding anything, back on the button.
      await dialog.getByRole("button", { name: c.cancel, exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(addButton).toBeFocused();
      await expect(categoryRows(page)).toHaveCount(seed.categories.length);

      const name = lang === "en" ? "Frozen food" : "أطعمة مجمدة";
      await addButton.click();
      await expect(nameField).toHaveValue(""); // starts fresh
      await nameField.fill(name);
      await nameField.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(notice(page).getByText(fill(c.added, { category: name }), { exact: true })).toBeFocused();
      await expect(categoryRows(page)).toHaveCount(seed.categories.length + 1);
      await expect(categoryLink(page, name)).toContainText(count(0));

      // On Products, the product form offers it; a product saved in it counts on the Categories page.
      await goToProducts(page);
      await page.getByRole("button", { name: t.add }).first().click();
      const product = lang === "en" ? "Frozen peas" : "بازلاء مجمدة";
      await fillProduct(page, { name: product, category: name, quantity: "4", reorder: "2", cost: "1", price: "2" });
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitAdd }).click();
      await expect(page.getByRole("status")).toContainText(t.messages.added.replace("{product}", product));
      expect(await optionsOf(page, filterSelect(page))).toContain(name);
      await goToCategories(page);
      await expect(categoryLink(page, name)).toContainText(count(1));
    });

    test("the pencil renames: another category's name is refused, and products show the new name", async ({ page }) => {
      await page.goto(`/${lang}/categories`);
      const drinks = categoryName("drinks");
      const bakery = categoryName("bakery");

      await rowButton(page, c.renameLabel, drinks).click();
      const dialog = page.getByRole("dialog", { name: fill(c.renameTitle, { category: drinks }) });
      const input = dialog.getByLabel(c.nameLabel, { exact: true });
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(drinks);
      await input.fill(` ${bakery.toLowerCase()} `);
      await expect(dialog.getByText(fill(c.errors.taken, { category: bakery }))).toBeVisible();
      await dialog.getByRole("button", { name: c.save, exact: true }).click();
      await expect(input).toBeFocused();
      await input.fill("");
      await input.press("Enter");
      await expect(dialog.getByText(c.errors.required)).toBeVisible();

      const renamed = lang === "en" ? "Cold drinks" : "مشروبات باردة";
      await input.fill(renamed);
      await dialog.getByRole("button", { name: c.save, exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(notice(page).getByText(fill(c.renamed, { old: drinks, category: renamed }), { exact: true })).toBeFocused();

      // Cancel leaves the name as it was and goes back to the row's pencil.
      await rowButton(page, c.renameLabel, bakery).click();
      await page.getByRole("dialog").getByLabel(c.nameLabel, { exact: true }).fill("Something else");
      await page.getByRole("dialog").getByRole("button", { name: c.cancel, exact: true }).click();
      await expect(rowButton(page, c.renameLabel, bakery)).toBeFocused();
      await expect(categoryLink(page, bakery)).toHaveCount(1);

      await expect(categoryLink(page, renamed)).toContainText(count(inCategory("drinks")));
      await categoryLink(page, renamed).click();
      await expect(productRows(page)).toHaveCount(inCategory("drinks"));
      for (const row of await productRows(page).all()) await expect(row).toContainText(renamed);
    });

    test("the bin deletes one at once, says where its products went, and Undo brings it back with them", async ({ page }) => {
      await page.goto(`/${lang}/products?category=dairy`);
      await expect(filterSelect(page)).toHaveText(categoryName("dairy"));
      await goToCategories(page);
      const toast = page.getByTestId("toast");
      const dairy = categoryName("dairy");
      const dairyProducts = products.filter((p) => p.categoryId === "dairy");

      await rowButton(page, c.deleteLabel, dairy).click();
      await expect(page.getByRole("dialog")).toHaveCount(0); // no question
      await expect(toast).toContainText(fill(c.deleted, { category: dairy }));
      await expect(toast).toContainText(fill(c.used, { products: count(dairyProducts.length) }));
      await expect(categoryLink(page, dairy)).toHaveCount(0);
      await toast.getByRole("button", { name: dict.common.undo }).click();
      await expect(toast).toContainText(fill(c.restored, { category: dairy }));
      await expect(categoryLink(page, dairy)).toContainText(count(dairyProducts.length));
      await expect(categoryLink(page, t.noCategory)).toHaveCount(0);

      await rowButton(page, c.deleteLabel, dairy).click();
      await expect(categoryLink(page, dairy)).toHaveCount(0);

      // The page now lists "No category" (with no box to tick) with the products that were in Dairy, and it opens them.
      await expect(categoryRows(page)).toHaveCount(seed.categories.length); // the others, plus No category
      // Boxes: Select all, and one per remaining category (the seed's, less Dairy).
      await expect(page.locator("#categories").getByRole("checkbox")).toHaveCount(seed.categories.length);
      await expect(categoryLink(page, t.noCategory)).toContainText(count(dairyProducts.length));
      await categoryLink(page, t.noCategory).click();
      await expect(filterSelect(page)).toHaveText(t.noCategory);
      await expect(productRows(page)).toHaveCount(dairyProducts.length);
      for (const row of await productRows(page).all()) await expect(row).toContainText(t.noCategory);

      // Going back to the list that was filtered by Dairy shows every product instead.
      await page.goBack();
      await page.goBack();
      await expect(page).toHaveURL(/category=dairy|\/products$/);
      await expect(filterSelect(page)).toHaveText(t.allCategories);
      expect(await optionsOf(page, filterSelect(page))).not.toContain(dairy);
    });

    test("10 categories to a page: an 11th opens page 2, ticks stay on their page, and emptying the last page goes back", async ({ page }) => {
      await page.goto(`/${lang}/categories`);
      await expect(pager(page)).toHaveCount(0); // the sample's 6 fit on one page

      const added = [1, 2, 3, 4, 5].map((n) => (lang === "en" ? `Shelf ${n}` : `رف ${n}`));
      for (const name of added) {
        await page.getByRole("button", { name: c.add, exact: true }).click();
        await page.getByRole("dialog").getByLabel(c.nameLabel, { exact: true }).fill(name);
        await page.getByRole("dialog").getByLabel(c.nameLabel, { exact: true }).press("Enter");
        await expect(page.getByRole("dialog")).toBeHidden();
        await expect(categoryLink(page, name)).toBeVisible(); // the list shows the page it's on
      }
      const sorted = sortByName([...seed.categories, ...added.map((name) => ({ id: name, name }))], lang).map((category) => category.name);
      const pageText = (n: number) => t.pagination.pageOf.replace("{page}", String(n)).replace("{pages}", "2");
      const previous = pager(page).getByRole("button", { name: t.pagination.previous });
      const next = pager(page).getByRole("button", { name: t.pagination.next });
      if ((await previous.getAttribute("aria-disabled")) !== "true") await previous.click();
      await expect(pager(page)).toContainText(pageText(1));
      await expect(categoryRows(page)).toHaveCount(PAGE_SIZE);
      for (const [index, name] of sorted.slice(0, PAGE_SIZE).entries()) await expect(categoryRows(page).nth(index)).toContainText(name);

      // Select all ticks this page's 10; moving to page 2 clears them.
      await selectAll(page).check();
      await expect(page.locator("#categories").getByText(fill(c.selected, { n: PAGE_SIZE }), { exact: true })).toBeVisible();
      await next.click();
      await expect(pager(page)).toContainText(pageText(2));
      await expect(categoryRows(page)).toHaveCount(1);
      await expect(categoryRows(page).first()).toContainText(sorted[PAGE_SIZE]);
      await expect(page.getByRole("button", { name: c.deleteSelected, exact: true })).toHaveCount(0);
      await previous.click();
      await expect(selectBox(page, sorted[0])).not.toBeChecked();

      // Deleting the only category on page 2 goes back to page 1, and one page needs no pager.
      // If it had products, they now show as "No category" at the end of the (now only) page.
      const last = sorted[PAGE_SIZE];
      const lastId = seed.categories.find((category) => category.name === last)?.id;
      const moved = lastId ? inCategory(lastId) : 0;
      await next.click();
      await rowButton(page, c.deleteLabel, last).click();
      await expect(pager(page)).toHaveCount(0);
      await expect(categoryLink(page, last)).toHaveCount(0);
      await expect(categoryRows(page)).toHaveCount(PAGE_SIZE + (moved > 0 ? 1 : 0));
      if (moved > 0) await expect(categoryLink(page, t.noCategory)).toContainText(count(moved));
    });

    test("ticking several categories deletes them together, after one question", async ({ page }) => {
      await page.goto(`/${lang}/categories`);
      const dairy = categoryName("dairy");
      const bakery = categoryName("bakery");
      const deleteSelected = page.getByRole("button", { name: c.deleteSelected, exact: true });
      const selectedText = (n: number) => page.locator("#categories").getByText(fill(c.selected, { n }), { exact: true });

      // Nothing ticked: no Delete selected.
      await expect(deleteSelected).toHaveCount(0);

      // Select all ticks every row; again unticks them.
      await selectAll(page).check();
      await expect(selectedText(seed.categories.length)).toBeVisible();
      for (const category of seed.categories) await expect(selectBox(page, category.name)).toBeChecked();
      await selectAll(page).uncheck();
      for (const category of seed.categories) await expect(selectBox(page, category.name)).not.toBeChecked();
      await expect(deleteSelected).toHaveCount(0);

      // Some ticked: Select all shows a dash, and Clear unticks them.
      await selectBox(page, dairy).check();
      await selectBox(page, bakery).check();
      await expect(selectedText(2)).toBeVisible();
      await expect(selectAll(page)).toHaveJSProperty("indeterminate", true);
      await page.getByRole("button", { name: c.clearSelection, exact: true }).click();
      await expect(selectBox(page, dairy)).not.toBeChecked();
      await expect(selectBox(page, bakery)).not.toBeChecked();
      await expect(selectAll(page)).toHaveJSProperty("indeterminate", false);

      await selectBox(page, dairy).check();
      await selectBox(page, bakery).check();
      await deleteSelected.click();
      const question = page.getByRole("dialog", { name: fill(c.deleteTitleMany, { categories: categoryCount(2) }) });
      const moved = inCategory("dairy") + inCategory("bakery");
      await expect(question).toContainText(fill(c.usedMany, { products: count(moved) }));
      await expect(question.getByRole("button", { name: c.cancel, exact: true })).toBeFocused();
      await question.getByRole("button", { name: c.cancel, exact: true }).click();
      await expect(deleteSelected).toBeFocused();
      await expect(categoryRows(page)).toHaveCount(seed.categories.length); // nothing deleted
      await expect(selectBox(page, dairy)).toBeChecked(); // and still ticked

      await deleteSelected.click();
      await question.getByRole("button", { name: c.confirmDeleteMany, exact: true }).click();
      await expect(question).toBeHidden();
      await expect(notice(page).getByText(fill(c.deletedMany, { categories: categoryCount(2) }), { exact: true })).toBeFocused();
      await expect(categoryLink(page, dairy)).toHaveCount(0);
      await expect(categoryLink(page, bakery)).toHaveCount(0);
      await expect(categoryLink(page, t.noCategory)).toContainText(count(moved));
      await expect(deleteSelected).toHaveCount(0); // the ticks went with them

      // The Products filter no longer lists them.
      await goToProducts(page);
      const left = await optionsOf(page, filterSelect(page));
      expect(left).not.toContain(dairy);
      expect(left).not.toContain(bakery);
    });
  });

  test.describe(`${lang}: products on a phone`, () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("the Categories page, its selection bar and its modals fit small phones, with 44px tap targets", async ({ page }) => {
      const c = t.categories;
      const dialog = page.getByRole("dialog");
      const settle = () => page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
      const checkPage = async () => {
        await settle();
        const audit = await auditLayout(page, { minTarget: 44 });
        expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
        expect(audit.leaking).toEqual([]);
        expect(audit.smallTargets).toEqual([]);
        expect(audit.overflowingText).toEqual([]);
      };
      const checkModal = async () => {
        // The modal zooms in from 95%: measure it once it has settled.
        await expect(dialog).toBeVisible();
        await settle();
        const audit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
        expect(audit.leaking).toEqual([]);
        expect(audit.smallTargets).toEqual([]);
        expect(audit.smallInputs).toEqual([]);
        expect(audit.overflowingText).toEqual([]);
        const size = await dialog.evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }));
        expect(size.scroll).toBeLessThanOrEqual(size.client);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      };
      const dairy = categoryName("dairy");
      const bakery = categoryName("bakery");

      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(`/${lang}/products`);
        // The Categories tab is in the bottom bar.
        await page.getByRole("link", { name: dict.appNav.categories, exact: true }).click();
        await expect(page.getByTestId("category-rows").getByRole("listitem")).toHaveCount(seed.categories.length);
        // No room for "View products" beside the name on a phone: the arrow says it alone.
        await expect(page.getByTestId("category-rows").getByText(c.viewProducts, { exact: true }).first()).toBeHidden();
        await checkPage();

        // With rows ticked, the bar's count, Clear and Delete selected still fit.
        await page.getByRole("checkbox", { name: fill(c.selectLabel, { category: dairy }), exact: true }).check();
        await page.getByRole("checkbox", { name: fill(c.selectLabel, { category: bakery }), exact: true }).check();
        await checkPage();

        await page.getByRole("button", { name: c.add, exact: true }).click();
        // A name and its warning wrap instead of widening the modal.
        await dialog.getByLabel(c.nameLabel, { exact: true }).fill(dairy);
        await expect(dialog.getByText(fill(c.errors.taken, { category: dairy }))).toBeVisible();
        await checkModal();

        await page.getByRole("button", { name: fill(c.renameLabel, { category: bakery }), exact: true }).click();
        await checkModal();
        await page.getByRole("button", { name: c.deleteSelected, exact: true }).click();
        await expect(dialog.getByRole("button", { name: c.confirmDeleteMany, exact: true })).toBeVisible();
        await checkModal();
      }
    });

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

test("a search typed before the page finishes loading, and a category in the address, still filter the list", async ({ page }) => {
  // Hold the page's JavaScript back, like a slow phone connection, so we act on the plain HTML first.
  let release: () => void = () => {};
  const scriptsHeld = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/chunks/**/*.js", async (route) => {
    await scriptsHeld;
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/en/products?category=dairy", { waitUntil: "commit" });
  await page.locator("input[name=search]").fill("milk");

  release(); // now let the page load and take over
  await expect.poll(() => rowNames(page), { timeout: 20_000 }).toEqual(expectedNames("en", 1, "milk", "dairy"));
  await expect(page.getByLabel(en.products.categoryFilterLabel, { exact: true })).toHaveText(en.products.sampleCategories.dairy);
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
  await page.keyboard.press("Escape");

  // The Categories page, then its modals: a warning, a rename, one delete and several.
  const c = ar.products.categories;
  const dairy = ar.products.sampleCategories.dairy;
  const bakery = ar.products.sampleCategories.bakery;
  await page
    .getByRole("navigation", { name: ar.appNav.label })
    .getByRole("link", { name: ar.appNav.categories, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(c.heading);
  expect(await englishWords()).toEqual([]);
  await page.getByRole("button", { name: c.add, exact: true }).click();
  await page.getByRole("dialog").getByLabel(c.nameLabel, { exact: true }).fill(dairy);
  await expect(page.getByRole("dialog").getByText(fill(c.errors.taken, { category: dairy }))).toBeVisible();
  expect(await englishWords()).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: fill(c.renameLabel, { category: dairy }), exact: true }).click();
  expect(await englishWords()).toEqual([]);
  await page.keyboard.press("Escape");
  // Deleting one: the note with Undo.
  await page.getByRole("button", { name: fill(c.deleteLabel, { category: dairy }), exact: true }).click();
  const inDairy = seedFor("ar").products.filter((p) => p.categoryId === "dairy").length;
  const toast = page.getByTestId("toast");
  await expect(toast).toContainText(fill(c.used, { products: plural("ar", inDairy, ar.dashboard.products) }));
  expect(await englishWords()).toEqual([]);
  await toast.getByRole("button", { name: ar.common.undo }).click();
  await expect(page.getByTestId("category-rows").getByText(dairy, { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: fill(c.selectLabel, { category: dairy }), exact: true }).check();
  await page.getByRole("checkbox", { name: fill(c.selectLabel, { category: bakery }), exact: true }).check();
  await page.getByRole("button", { name: c.deleteSelected, exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await englishWords()).toEqual([]);
  await page.getByRole("dialog").getByRole("button", { name: c.confirmDeleteMany, exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await englishWords()).toEqual([]);
});

test("Next and Previous slide the list to the new page, and switch instantly with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Records each View Transition: its direction and whether the list got its own slide.
  const watchTurns = () =>
    page.evaluate(() => {
      const real = document.startViewTransition.bind(document);
      Object.assign(window, { turns: [] as { direction?: string; listMoved: boolean }[] });
      document.startViewTransition = ((update: ViewTransitionUpdateCallback) => {
        const transition = real(update);
        transition.ready.then(() =>
          requestAnimationFrame(() =>
            (window as unknown as { turns: { direction?: string; listMoved: boolean }[] }).turns.push({
              direction: document.documentElement.dataset.pageTurn,
              listMoved: document
                .getAnimations()
                .some((animation) => (animation.effect as KeyframeEffect | null)?.pseudoElement === "::view-transition-new(page-list)"),
            })
          )
        );
        return transition;
      }) as typeof document.startViewTransition;
    });
  const turns = () => page.evaluate(() => (window as unknown as { turns: unknown[] }).turns);
  const pager = page.getByRole("navigation", { name: en.products.pagination.label });

  // The rows' tiny charts arrive once the page has started: only then does a click turn the page.
  const ready = () => expect(productRows(page).first().getByRole("img")).toBeVisible();
  await page.goto("/en/products");
  await ready();
  await watchTurns();
  await pager.getByRole("button", { name: en.products.pagination.next }).click();
  await expect.poll(turns).toEqual([{ direction: "forward", listMoved: true }]);
  await expect.poll(() => rowNames(page)).toEqual(expectedNames("en", 2));
  await pager.getByRole("button", { name: en.products.pagination.previous }).click();
  await expect.poll(turns).toEqual([
    { direction: "forward", listMoved: true },
    { direction: "back", listMoved: true },
  ]);
  await expect.poll(() => rowNames(page)).toEqual(expectedNames("en", 1));
  // The direction mark is gone once the slide is over.
  await expect(page.locator("html")).not.toHaveAttribute("data-page-turn");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/en/products");
  await ready();
  await watchTurns();
  await pager.getByRole("button", { name: en.products.pagination.next }).click();
  await expect.poll(() => rowNames(page)).toEqual(expectedNames("en", 2));
  expect(await turns()).toEqual([]);
});

test("a product's page fits small phones in every language, with 44px tap targets", async ({ page }) => {
  for (const lang of ["en", "ar"] as const) {
    const t = dictionaries[lang].products;
    const milk = seedFor(lang).products.find((p) => p.id === "milk")!;
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${lang}/products/milk`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(milk.name);
      await expect(page.getByRole("region", { name: t.page.sales, exact: true }).getByTestId("product-recent-sales")).toBeVisible();
      const audit = await auditLayout(page, { minTarget: 44 });
      expect(audit.pageOverflow.scrollWidth).toBe(audit.pageOverflow.clientWidth);
      expect(audit.leaking).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
      expect(audit.overflowingText).toEqual([]);
    }
  }
});

test("a product's last week before expiring says so, and a card swipes to its sales or away", async ({ page, browser }) => {
  // The whole milk expires 3 days after the sample shop's own date.
  await page.goto("/en/products");
  const milk = seedFor("en").products.find((p) => p.id === "milk")!;
  await page.getByLabel(en.products.searchLabel, { exact: true }).fill(milk.name);
  await expect(productRows(page).first()).toContainText(fill(en.products.expiresIn, { days: plural("en", 3, en.dashboard.days) }));

  const phone = await browser.newContext(devices["iPhone 13"]);
  const touch = await phone.newPage();
  await touch.goto("/en/products");
  const name = expectedNames("en", 1)[0];
  const card = touch.getByTestId("product-cards").locator("> li").first();
  // A finger dragging sideways: touch pointer events, as a phone sends them.
  const swipe = async (dx: number) => {
    await card.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    const box = (await card.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + 30];
    const client = await phone.newCDPSession(touch);
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 8; step++) {
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * step) / 8, y }] });
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(40); // not far enough: it slides back
  await expect(card).toContainText(name);
  await swipe(150);
  await expect(touch).toHaveURL(/\/en\/products\/[^/]+$/); // its page, with its sales
  await expect(touch.getByRole("heading", { level: 1 })).toHaveText(name);
  await touch.goBack();
  await expect(card).toContainText(name);
  await swipe(-150);
  await expect(touch.getByTestId("toast")).toContainText(fill(en.products.messages.deleted, { product: name }));
  await phone.close();
});

test("the address remembers the search and page, and an unknown product says so", async ({ page }) => {
  // Page 2, then a reload: still page 2.
  await page.goto("/en/products");
  await expect(productRows(page).first().getByRole("img")).toBeVisible(); // the page has started
  await page.getByRole("navigation", { name: en.products.pagination.label }).getByRole("button", { name: en.products.pagination.next }).click();
  await expect(page).toHaveURL(/\/en\/products\?page=2$/);
  await page.reload();
  await expect.poll(() => rowNames(page)).toEqual(expectedNames("en", 2));

  // A link with a search in it opens the list searched.
  const milk = seedFor("en").products.find((p) => p.id === "milk")!;
  await page.goto(`/en/products?q=${encodeURIComponent(milk.name)}`);
  await expect(page.getByLabel(en.products.searchLabel, { exact: true })).toHaveValue(milk.name);
  await expect.poll(() => rowNames(page)).toEqual([milk.name]);

  // An old link to a deleted product explains itself and leads back to the list.
  await page.goto("/en/products/not-a-product");
  await expect(page.getByText(en.products.page.goneLine)).toBeVisible();
  await page.getByRole("link", { name: en.products.page.goneButton }).click();
  await expect(page).toHaveURL(/\/en\/products$/);
});
