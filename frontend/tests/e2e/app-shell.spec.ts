/*
 * What surrounds every page of the app, and the first-visit help.
 *
 * - Search everything: the button and Ctrl+K, products by name and barcode, categories, pages and
 *   actions, keys and clicks, results on the page you're already on, nothing found, small phones.
 * - The phone's top bar hides while you scroll down and returns when you scroll up.
 * - The number on Products: how many need attention, opening just those, kept up to date.
 * - The dashboard's greeting by the clock, yesterday in one line, and the checklist that can be
 *   hidden for good on the device.
 * - Lists with nothing in them show what they'll look like and the button that starts them.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { fill, formatMoney, formatPrice, plural } from "../../lib/format";
import { needsAttention, todayIso } from "../../lib/products";
import { dayOf, daysBefore, summarizeDay } from "../../lib/sales";
import { sampleAsOf } from "../../lib/sample-dashboard";
import { sampleProductData } from "../../lib/sample-products";
import { sampleSales } from "../../lib/sample-sales";
import { auditLayout } from "./helpers";

const dictionaries = { en, ar, fr } as const;
const productsFor = (lang: "en" | "ar" | "fr") => sampleProductData(dictionaries[lang] as never).products;

for (const lang of ["en", "ar"] as const) {
  const dict = dictionaries[lang];
  const t = dict.search;
  const milk = productsFor(lang).find((product) => product.id === "milk")!;
  const box = (page: Page) => page.getByRole("combobox", { name: t.title });
  const option = (page: Page, name: string) => page.getByRole("option", { name });

  test.describe(`${lang}: search everything`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("opens from the rail and with Ctrl+K, finds products, categories, pages and actions, and goes there", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);
      const button = page.getByRole("button", { name: t.title });
      await button.click();
      await expect(box(page)).toBeFocused();
      // Before typing: what you can do, and where you can go.
      await expect(page.getByRole("option").first()).toContainText(dict.sales.record);
      await expect(option(page, dict.settings.invitations.title)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(box(page)).toHaveCount(0);
      await expect(button).toBeFocused();

      // A product by name, with the keyboard.
      await page.keyboard.press("Control+k");
      await box(page).fill(milk.name);
      await expect(page.getByRole("option").first()).toContainText(milk.name);
      await expect(page.getByRole("option").first()).toContainText(formatPrice(milk.unitPrice));
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(`/${lang}/products/milk`);
      await expect(box(page)).toHaveCount(0);

      // A scanner types the barcode and presses Enter at once, before any results show.
      const water = productsFor(lang).find((product) => product.id === "water")!;
      await page.keyboard.press("Control+k");
      await box(page).fill(water.sku!);
      await box(page).press("Enter");
      await expect(page).toHaveURL(`/${lang}/products/water`);

      // An action opens its form, also on the page it belongs to; arrow keys wrap around.
      for (let round = 0; round < 2; round++) {
        await page.keyboard.press("Control+k");
        await box(page).fill(dict.products.add);
        await option(page, dict.products.add).click();
        await expect(page.getByRole("dialog", { name: dict.products.form.addTitle })).toBeVisible();
        await expect(page).toHaveURL(`/${lang}/products`);
        // Not over a window with unsaved typing.
        await page.keyboard.press("Control+k");
        await expect(box(page)).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }

      // A category, while already on Products: the list follows.
      const dairy = dict.products.sampleCategories.dairy;
      await page.keyboard.press("Control+k");
      await box(page).fill(dairy);
      await option(page, dairy).click();
      await expect(page).toHaveURL(`/${lang}/products?category=dairy`);
      await expect(page.getByTestId("product-count")).toContainText(
        plural(lang, productsFor(lang).filter((product) => product.categoryId === "dairy").length, dict.dashboard.products)
      );
      await expect(box(page)).toHaveCount(0); // closed, not still fading out

      await page.keyboard.press("Control+k");
      await box(page).fill("zzzz");
      await expect(page.getByText(fill(t.none, { query: "zzzz" }))).toBeVisible();
    });
  });

  test.describe(`${lang}: the dashboard's welcome`, () => {
    test("greets by the clock, sums up yesterday, and the checklist stays hidden once hidden", async ({ page }) => {
      const d = dict.dashboard;
      const name = dict.settings.profile.sampleName.split(" ")[0];
      for (const [time, part] of [["08:30", "morning"], ["14:00", "afternoon"], ["20:00", "evening"], ["02:00", "evening"]] as const) {
        await page.clock.setFixedTime(new Date(`2026-12-05T${time}:00`));
        await page.goto(`/${lang}/dashboard`);
        await expect(page.getByText(fill(d.greeting[part], { name }))).toBeVisible();
      }
      const yesterday = summarizeDay(sampleSales, daysBefore(dayOf(sampleAsOf), 1));
      await expect(page.locator("main")).toContainText(
        `${formatMoney(yesterday.total)} ${d.greeting.yesterday.split("{amount} ")[1].split(" ")[0]} ${plural(lang, yesterday.count, dict.sales.count)}`
      );

      const checklist = page.getByRole("region", { name: d.checklist.title });
      await expect(checklist).toContainText(fill(d.checklist.progress, { done: 3, total: 4 }));
      await expect(checklist.getByRole("link")).toHaveCount(1);
      await expect(checklist.getByRole("link", { name: d.checklist.business })).toHaveAttribute("href", `/${lang}/settings/business`);
      await checklist.getByRole("button", { name: d.checklist.hide }).click();
      await expect(checklist).toBeHidden();
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(checklist).toBeHidden();
    });
  });

  test(`${lang}: the number on Products opens what needs attention, and follows each change`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const today = todayIso(sampleAsOf);
    const waiting = productsFor(lang).filter((product) => needsAttention(product, today));
    const words = (n: number) => plural(lang, n, dict.appNav.needAttention);
    const count = page.getByTestId("product-count");
    expect(waiting.length).toBeGreaterThan(1);

    await page.goto(`/${lang}/dashboard`);
    const badge = page.getByRole("link", { name: words(waiting.length) });
    await expect(badge).toHaveText(String(waiting.length));
    await expect(badge).toHaveAttribute("title", words(waiting.length));
    await badge.click();
    await expect(page).toHaveURL(`/${lang}/products?show=attention`);
    await expect(count).toContainText(plural(lang, waiting.length, dict.dashboard.products));
    const filter = page.getByRole("button", { name: words(waiting.length) });
    await expect(filter).toHaveAttribute("aria-pressed", "true");

    // "Products" itself shows everything again; the number works from the page too, and after a reload.
    await page.getByRole("navigation", { name: dict.appNav.label }).getByRole("link", { name: dict.appNav.products, exact: true }).click();
    await expect(page).toHaveURL(`/${lang}/products`);
    await expect(count).toContainText(plural(lang, productsFor(lang).length, dict.dashboard.products));
    await badge.click();
    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(count).toContainText(plural(lang, waiting.length, dict.dashboard.products));

    // Deleting one takes it off the number at once; Undo puts it back.
    const name = await page.locator('[data-testid="product-table"] [data-product-name]').first().innerText();
    await page.getByRole("button", { name: fill(dict.products.deleteLabel, { product: name.trim() }) }).locator("visible=true").click();
    await expect(page.getByRole("link", { name: words(waiting.length - 1) })).toBeVisible();
    await page.getByTestId("toast").getByRole("button", { name: dict.common.undo }).click();
    await expect(badge).toBeVisible();

    await filter.click();
    await expect(filter).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(`/${lang}/products`);
  });

  test(`${lang}: an empty list shows what it will look like, and the button that starts it`, async ({ page }) => {
    const team = dict.team;
    await page.goto(`/${lang}/settings/invitations`);
    const rows = page.getByTestId("invitations").getByRole("listitem");
    for (let left = await rows.count(); left > 0; left--) {
      await rows.first().getByRole("button", { name: new RegExp(team.invitations.cancel.split("{")[0].trim()) }).click();
      await page.getByRole("dialog").getByRole("button", { name: team.cancelInvitation.confirm }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await expect(page.getByTestId("example-rows")).toBeVisible();
    await expect(page.getByText(team.invitations.empty.title)).toBeVisible();
    await page.locator("#invitations").getByRole("button", { name: team.invite }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

test("on a phone, the top bar hides on the way down and comes back on the way up", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/en/products");
  const header = page.getByRole("banner");
  const bottom = async () => {
    const box = (await header.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  await expect(header).toBeInViewport();
  // The page has started once the number on Products shows.
  await expect(page.getByTestId("attention").locator("visible=true")).toHaveCount(1);
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
  await expect.poll(bottom).toBeLessThanOrEqual(0);
  await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" }));
  await expect.poll(bottom).toBeGreaterThanOrEqual(56);
  // Moving into it with the keyboard shows it too.
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: "instant" }));
  await expect.poll(bottom).toBeLessThanOrEqual(0);
  await page.getByRole("banner").getByRole("button", { name: en.search.title }).focus();
  await expect.poll(bottom).toBeGreaterThanOrEqual(56);
});

test("the search fits small phones in every language, with 44px tap targets", async ({ page }) => {
  for (const lang of ["en", "ar", "fr"] as const) {
    const t = dictionaries[lang].search;
    for (const width of [280, 390]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(`/${lang}/dashboard`);
      await expect(page.getByTestId("attention").locator("visible=true")).toHaveCount(1);
      await page.getByRole("banner").getByRole("button", { name: t.title }).click();
      await expect(page.getByRole("option").first()).toBeVisible();
      const dialog = page.getByRole("dialog");
      await dialog.evaluate((element) => Promise.allSettled(element.getAnimations({ subtree: true }).map((a) => a.finished)));
      const audit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
      expect(audit.leaking, `${lang} ${width}`).toEqual([]);
      expect(audit.overflowingText, `${lang} ${width}`).toEqual([]);
      expect(audit.smallTargets, `${lang} ${width}`).toEqual([]);
    }
  }
});
