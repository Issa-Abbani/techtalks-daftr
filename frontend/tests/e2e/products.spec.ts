/*
 * The Products screen (/[lang]/products, the navbar's Products tab).
 *
 * - The rules on their own: reading typed numbers (Arabic digits too), search, form checks.
 * - The list shows the sample products, sorted by name, with the right stock status.
 * - Search and the category filter, alone and together, with their empty states.
 * - Adding, editing and deleting through modals: validation, focus, messages, Escape.
 * - Phones get cards with 44px buttons and no sideways scrolling; the Arabic page has no English.
 * Expected values come from the same code the page uses, so the tests stay in sync with it.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { formatPrice } from "../../lib/format";
import {
  filterProducts,
  formValuesFor,
  normalizeForSearch,
  parseAmount,
  sortByName,
  validateProductForm,
} from "../../lib/products";
import { sampleAsOf } from "../../lib/sample-dashboard";
import { sampleProductList } from "../../lib/sample-products";
import { stockStatus } from "../../lib/stock-status";
import { auditLayout } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;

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

    const products = sampleProductList(en as never);
    expect(filterProducts(products, "milk", "all").map((p) => p.id).sort()).toEqual(["milk", "oatMilk"]);
    expect(filterProducts(products, "milk", "dairy").length).toBe(2);
    expect(filterProducts(products, "milk", "drinks")).toEqual([]);
    expect(filterProducts(products, "", "drinks").map((p) => p.id).sort()).toEqual(["juice", "water"]);
  });

  test("the form rejects missing, wrong and duplicate values, and accepts good ones", () => {
    const empty = validateProductForm(formValuesFor(), []);
    expect(empty.errors).toEqual({
      name: "nameRequired",
      category: "categoryRequired",
      quantity: "quantityRequired",
      reorderLevel: "reorderRequired",
      unitCost: "priceRequired",
      unitPrice: "priceRequired",
    });

    const good = { name: "Oat milk 2L", category: "dairy", unit: "pcs", quantity: "12", reorderLevel: "4", unitCost: "2", unitPrice: "3.50" };
    const result = validateProductForm(good, ["Butter croissant"]);
    expect(result.errors).toBeNull();
    if (!result.errors) expect(result.product).toEqual({ ...good, quantity: 12, reorderLevel: 4, unitCost: 2, unitPrice: 3.5 });

    // Same name in a different case is still the same product.
    expect(validateProductForm({ ...good, name: "oat MILK 2l" }, ["Oat milk 2L"]).errors).toEqual({ name: "nameTaken" });
    // Half a piece isn't possible, but half a kilo is.
    expect(validateProductForm({ ...good, quantity: "2.5" }, []).errors).toEqual({ quantity: "wholeNumber" });
    expect(validateProductForm({ ...good, unit: "kg", quantity: "2.5" }, []).errors).toBeNull();
    expect(validateProductForm({ ...good, unitPrice: "2.505" }, []).errors).toEqual({ unitPrice: "priceInvalid" });
    expect(validateProductForm({ ...good, unitCost: "-1" }, []).errors).toEqual({ unitCost: "priceInvalid" });
    expect(validateProductForm({ ...good, quantity: "1000000000" }, []).errors).toEqual({ quantity: "tooBig" });
    expect(validateProductForm({ ...good, quantity: "١٢" }, []).errors).toBeNull();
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
  const samples = sampleProductList(dict as never);
  const sortedNames = sortByName(samples, lang).map((p) => p.name);
  const field = (page: Page, label: string) => page.getByRole("dialog").getByLabel(label, { exact: true });

  test.describe(`${lang}: products on a wide screen`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("lists the sample products by name, with their stock status and price", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.heading);
      const nav = page.getByRole("navigation", { name: dict.appNav.label });
      await expect(nav.getByRole("link", { name: dict.appNav.products })).toHaveAttribute("aria-current", "page");
      await expect(page.locator("#products").getByText(dict.dashboard.sampleData, { exact: true })).toBeVisible();

      expect(await rowNames(page)).toEqual(sortedNames);
      for (const product of samples) {
        const row = productRows(page).filter({ hasText: product.name });
        await expect(row).toContainText(dict.stockStatus[stockStatus(product, sampleAsOf)]);
        await expect(row).toContainText(formatPrice(product.unitPrice));
      }
    });

    test("search narrows the list, and a search with no match offers to clear it", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const search = page.getByLabel(t.searchLabel, { exact: true });
      const milk = samples.find((p) => p.id === "milk")!;
      // Search for the last word of the whole milk's name ("1L" / "لتر") to match several products.
      const word = milk.name.split(" ").at(-1)!;
      await search.fill(word);
      const expected = sortByName(filterProducts(samples, word, "all"), lang).map((p) => p.name);
      expect(expected.length).toBeGreaterThan(1);
      await expect.poll(() => rowNames(page)).toEqual(expected);

      await search.fill("zzzz");
      await expect(productRows(page)).toHaveCount(0);
      await expect(page.getByText(t.noMatch.title.replace("{query}", "zzzz"))).toBeVisible();
      await page.getByRole("button", { name: t.noMatch.button }).click();
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();
      await expect(productRows(page)).toHaveCount(samples.length);
    });

    test("the category filter works alone and with search", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const category = page.getByLabel(t.categoryFilterLabel, { exact: true });
      await category.selectOption("dairy");
      const dairy = sortByName(filterProducts(samples, "", "dairy"), lang).map((p) => p.name);
      await expect.poll(() => rowNames(page)).toEqual(dairy);
      await expect(page.getByTestId("product-count")).toHaveText(
        dict.dashboard.products[new Intl.PluralRules(lang === "ar" ? "ar-LB-u-nu-latn" : "en-GB").select(dairy.length)].replace("{n}", String(dairy.length))
      );

      // A category with nothing in it once searched: its own message and a way back.
      await page.getByLabel(t.searchLabel, { exact: true }).fill(samples.find((p) => p.id === "croissant")!.name);
      await expect(productRows(page)).toHaveCount(0);
      await page.getByLabel(t.searchLabel, { exact: true }).fill("");
      await category.selectOption("other");
      await expect(page.getByText(t.noneInCategory.title.replace("{category}", t.categories.other))).toBeVisible();
      await page.getByRole("button", { name: t.noneInCategory.button }).click();
      await expect(category).toHaveValue("all");
      await expect(productRows(page)).toHaveCount(samples.length);
    });

    test("adding: checks the form, then adds the product and says so", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const addButton = page.getByRole("button", { name: t.add }).first();
      await addButton.click();
      const dialog = page.getByRole("dialog", { name: t.form.addTitle });
      await expect(dialog).toBeVisible();
      await expect(field(page, t.form.nameLabel)).toBeFocused();

      // Submitting empty shows every error and focuses the first wrong field.
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();
      await expect(dialog.getByText(t.form.errors.nameRequired)).toBeVisible();
      await expect(dialog.getByText(t.form.errors.categoryRequired)).toBeVisible();
      await expect(dialog.getByText(t.form.errors.priceRequired)).toHaveCount(2);
      await expect(field(page, t.form.nameLabel)).toBeFocused();
      await expect(field(page, t.form.nameLabel)).toHaveAttribute("aria-invalid", "true");

      // A name the shop already uses is refused.
      const taken = samples[0].name;
      await field(page, t.form.nameLabel).fill(taken);
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();
      await expect(dialog.getByText(t.form.errors.nameTaken.replace("{product}", taken))).toBeVisible();

      // A good product, typed with Arabic digits on the Arabic page.
      const name = lang === "en" ? "Green tea" : "شاي أخضر";
      await field(page, t.form.nameLabel).fill(name);
      await field(page, t.form.categoryLabel).selectOption("coffee");
      await field(page, t.form.quantityLabel).fill(lang === "ar" ? "٠" : "0");
      await field(page, t.form.reorderLabel).fill(lang === "ar" ? "٥" : "5");
      await field(page, t.form.costLabel).fill(lang === "ar" ? "١٫٥" : "1.5");
      await field(page, t.form.priceLabel).fill("3");
      await dialog.getByRole("button", { name: t.form.submitAdd }).click();

      await expect(dialog).toBeHidden();
      const message = page.getByRole("status").getByText(t.messages.added.replace("{product}", name));
      await expect(message).toBeVisible();
      await expect(message).toBeFocused();
      await expect(productRows(page)).toHaveCount(samples.length + 1);
      await expect(productRows(page).filter({ hasText: name })).toContainText(dict.stockStatus.out);
    });

    test("adding a product the current search would hide clears the search so it shows", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await page.getByLabel(t.searchLabel, { exact: true }).fill(samples[0].name);
      await page.getByRole("button", { name: t.add }).first().click();
      const name = lang === "en" ? "Paper cups" : "أكواب ورقية";
      await field(page, t.form.nameLabel).fill(name);
      await field(page, t.form.categoryLabel).selectOption("other");
      await field(page, t.form.quantityLabel).fill("100");
      await field(page, t.form.reorderLabel).fill("20");
      await field(page, t.form.costLabel).fill("0.05");
      await field(page, t.form.priceLabel).fill("0");
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitAdd }).click();

      await expect(page.getByLabel(t.searchLabel, { exact: true })).toHaveValue("");
      await expect(productRows(page).filter({ hasText: name })).toBeVisible();
    });

    test("editing: the form starts filled in, and saving updates the row and its status", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const croissant = samples.find((p) => p.id === "croissant")!;
      await page.getByRole("button", { name: t.editLabel.replace("{product}", croissant.name) }).click();
      await expect(page.getByRole("dialog", { name: t.form.editTitle })).toBeVisible();
      await expect(field(page, t.form.nameLabel)).toHaveValue(croissant.name);
      await expect(field(page, t.form.quantityLabel)).toHaveValue(String(croissant.quantity));
      await expect(field(page, t.form.categoryLabel)).toHaveValue(croissant.category);

      // Its own name isn't "taken"; dropping to the reorder level makes it Low stock.
      await field(page, t.form.quantityLabel).fill(String(croissant.reorderLevel));
      await page.getByRole("dialog").getByRole("button", { name: t.form.submitEdit }).click();

      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.getByRole("status")).toContainText(t.messages.saved.replace("{product}", croissant.name));
      await expect(productRows(page).filter({ hasText: croissant.name })).toContainText(dict.stockStatus.low);
      await expect(productRows(page)).toHaveCount(samples.length);
    });

    test("deleting asks first: Cancel keeps the product, confirming removes it", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const water = samples.find((p) => p.id === "water")!;
      const deleteButton = page.getByRole("button", { name: t.deleteLabel.replace("{product}", water.name) });

      await deleteButton.click();
      const dialog = page.getByRole("dialog", { name: t.deleteDialog.title.replace("{product}", water.name) });
      await expect(dialog).toBeVisible();
      // The safe choice is focused, so Enter by reflex doesn't delete.
      await expect(dialog.getByRole("button", { name: t.deleteDialog.cancel })).toBeFocused();
      await dialog.getByRole("button", { name: t.deleteDialog.cancel }).click();
      await expect(dialog).toBeHidden();
      await expect(deleteButton).toBeFocused();
      await expect(productRows(page)).toHaveCount(samples.length);

      await deleteButton.click();
      await dialog.getByRole("button", { name: t.deleteDialog.confirm }).click();
      await expect(dialog).toBeHidden();
      await expect(productRows(page).filter({ hasText: water.name })).toHaveCount(0);
      const message = page.getByRole("status").getByText(t.messages.deleted.replace("{product}", water.name));
      await expect(message).toBeFocused();
    });

    test("Escape and the X close a modal and return focus to the button that opened it", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const addButton = page.getByRole("button", { name: t.add }).first();
      await addButton.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(addButton).toBeFocused();

      await addButton.click();
      await page.getByRole("dialog").getByRole("button", { name: t.close }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(productRows(page)).toHaveCount(samples.length);
    });

    test("deleting every product shows the empty state with a way to add one", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      for (let i = 0; i < samples.length; i++) {
        await productRows(page).first().getByRole("button", { name: new RegExp(`^${t.deleteButton}`) }).click();
        await page.getByRole("dialog").getByRole("button", { name: t.deleteDialog.confirm }).click();
        await expect(page.getByRole("dialog")).toBeHidden();
      }
      await expect(page.getByText(t.empty.title)).toBeVisible();
      await expect(page.getByText(t.empty.line)).toBeVisible();
      await page.locator("#products").getByRole("button", { name: t.add }).click();
      await expect(page.getByRole("dialog", { name: t.form.addTitle })).toBeVisible();
    });
  });

  test.describe(`${lang}: products on a phone`, () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("shows cards, fits the screen and keeps 44px tap targets", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      await expect(page.getByTestId("product-table")).toBeHidden();
      await expect(page.getByTestId("product-cards").locator("> li")).toHaveCount(samples.length);

      const audit = await auditLayout(page, { minTarget: 44 });
      expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
      expect(audit.leaking).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
      expect(audit.smallInputs).toEqual([]);

      // The add modal fits the phone screen and scrolls inside rather than off the page.
      await page.getByRole("button", { name: t.add }).first().click();
      const box = (await page.getByRole("dialog").boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(box.height).toBeLessThanOrEqual(812);
      const modalAudit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
      expect(modalAudit.smallTargets).toEqual([]);
      expect(modalAudit.smallInputs).toEqual([]);
    });

    test("cards edit and delete the right product", async ({ page }) => {
      await page.goto(`/${lang}/products`);
      const syrup = samples.find((p) => p.id === "syrup")!;
      const card = page.getByTestId("product-cards").locator("> li").filter({ hasText: syrup.name });
      await card.getByRole("button", { name: t.editLabel.replace("{product}", syrup.name) }).click();
      await expect(field(page, t.form.nameLabel)).toHaveValue(syrup.name);
      await page.keyboard.press("Escape");
      await card.getByRole("button", { name: t.deleteLabel.replace("{product}", syrup.name) }).click();
      await page.getByRole("dialog").getByRole("button", { name: t.deleteDialog.confirm }).click();
      await expect(page.getByTestId("product-cards").locator("> li")).toHaveCount(samples.length - 1);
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
  const dairyMilk = sortByName(filterProducts(sampleProductList(en as never), "milk", "dairy"), "en").map((p) => p.name);
  await expect.poll(() => rowNames(page), { timeout: 20_000 }).toEqual(dairyMilk);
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
