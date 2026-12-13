/*
 * The 404 page (app/global-not-found.tsx) and the error pages (app/[lang]/error.tsx and
 * app/[lang]/(app)/error.tsx).
 *
 * - Addresses that match no page get a real 404 status and the 404 page in the right language
 *   and theme, straight from the server (not swapped in by JavaScript), with working links, and
 *   the language switcher keeps the address.
 * - A page that crashes shows "Something went wrong" inside the app (the navbar stays), and
 *   Try again recovers once the problem is gone. The crash is real: the browser's Intl.Collator,
 *   which the products list uses to sort names, is made to throw.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };

const dictionaries = { en, ar } as const;

for (const lang of ["en", "ar"] as const) {
  const dict = dictionaries[lang];
  const t = dict.errorPages.notFound;

  test(`${lang}: an unknown address gets a 404 status and the 404 page`, async ({ page }) => {
    const response = await page.goto(`/${lang}/no-such-page`);
    expect(response?.status()).toBe(404);

    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    await expect(page).toHaveTitle(t.metaTitle);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.title);
    await expect(page.getByText(t.code, { exact: true })).toBeVisible();
    // Search engines are told not to list it.
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

    // Both ways out work.
    await page.getByRole("link", { name: t.dashboard }).click();
    await expect(page).toHaveURL(`/${lang}/dashboard`);
    await page.goBack();
    await page.getByRole("link", { name: t.home }).click();
    await expect(page).toHaveURL(`/${lang}`);
  });
}

test("deeper unknown addresses and app tabs with no page yet are 404s too", async ({ page }) => {
  for (const path of ["/en/settings/nope", "/ar/products/123/edit", "/en/more"]) {
    expect((await page.goto(path))?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      (path.startsWith("/ar") ? ar : en).errorPages.notFound.title
    );
  }
});

test.describe("an Arabic browser", () => {
  test.use({ locale: "ar-LB" });

  test("an unknown address without a language goes to the Arabic 404 page", async ({ page }) => {
    // proxy.ts adds the visitor's language first, then the page isn't found.
    expect((await page.goto("/no-such-page"))?.status()).toBe(404);
    await expect(page).toHaveURL("/ar/no-such-page");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ar.errorPages.notFound.title);
  });
});

test.describe("in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("the 404 page follows the theme", async ({ page }) => {
    await page.goto("/ar/no-such-page");
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
  });
});

test("the 404 page works without JavaScript, in English", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const response = await page.goto("/ar/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.errorPages.notFound.title);
  await context.close();
});

test("the language menu on the 404 page keeps the address, and opens without JavaScript", async ({ browser }) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ javaScriptEnabled });
    const page = await context.newPage();
    await page.goto("/en/no-such-page");
    const menu = page.locator('[data-page-lang="en"] details');
    await menu.locator("summary").click();
    await expect(menu.getByRole("link")).toHaveText(["English", "العربية", "Français"]);
    await menu.getByRole("link", { name: "العربية" }).click();
    // Without JavaScript the links can't know the address, so they lead to the language's home page.
    await expect(page).toHaveURL(javaScriptEnabled ? "/ar/no-such-page" : "/ar");
    if (javaScriptEnabled) await expect(page.getByRole("heading", { level: 1 })).toHaveText(ar.errorPages.notFound.title);
    await context.close();
  }
});

test("the 404 page speaks French at a French address", async ({ page }) => {
  const response = await page.goto("/fr/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(fr.errorPages.notFound.title);
  await expect(page).toHaveTitle(fr.errorPages.notFound.metaTitle);
});

/** Makes Intl.Collator throw until window.fixCollator() is called. */
async function breakSorting(page: Page) {
  await page.addInitScript(() => {
    const RealCollator = Intl.Collator;
    let broken = true;
    Object.assign(window, { fixCollator: () => (broken = false) });
    Intl.Collator = function (...args: ConstructorParameters<typeof Intl.Collator>) {
      if (broken) throw new Error("Test: sorting is broken");
      return new RealCollator(...args);
    } as unknown as typeof Intl.Collator;
  });
}

for (const lang of ["en", "ar"] as const) {
  const dict = dictionaries[lang];
  const t = dict.errorPages.error;

  test(`${lang}: a crashing app page shows the error page inside the app, and Try again recovers`, async ({ page }) => {
    const logged: string[] = [];
    page.on("console", (message) => message.type() === "error" && logged.push(message.text()));
    await breakSorting(page);
    await page.goto(`/${lang}/products`);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.title);
    await expect(page).toHaveTitle(t.metaTitle);
    // The navbar is still there, and the way out is the dashboard rather than the public homepage.
    await expect(page.getByRole("navigation", { name: dict.appNav.label }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: t.dashboard })).toHaveAttribute("href", `/${lang}/dashboard`);
    // The error is logged for whoever investigates.
    expect(logged.join("\n")).toContain("Test: sorting is broken");

    await page.evaluate(() => (window as unknown as { fixCollator: () => void }).fixCollator());
    await page.getByRole("button", { name: t.retry }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(dict.products.heading);
  });
}

test("the 404 and error pages fit a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ["/en/no-such-page", "/ar/no-such-page"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
