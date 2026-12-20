/*
 * Translation checks in a real browser.
 *
 * For each language: every string from its locale file appears on the page,
 * and no text from the other language slipped in. Also covers the redirect
 * from "/" to the visitor's language, 404 for unknown languages, and the
 * language switcher.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { switchLanguage } from "./helpers";

const dictionaries = { en, ar, fr } as const;

/** Every string in a locale file, with its path, e.g. { path: "nav.signIn", value: "Sign in" }. */
function flattenStrings(node: unknown, path = ""): { path: string; value: string }[] {
  if (Array.isArray(node)) return node.flatMap((v, i) => flattenStrings(v, `${path}[${i}]`));
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => flattenStrings(v, path ? `${path}.${k}` : k));
  }
  return [{ path, value: String(node) }];
}

// Text and translatable attributes the visitor can see or hear, minus elements marked as
// intentionally language-neutral (the language switcher shows the other language's name).
async function renderedText(page: Page) {
  return page.evaluate(() => {
    const clone = document.documentElement.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-i18n-ignore], script, style").forEach((el) => el.remove());
    const attrs = [...clone.querySelectorAll("[aria-label],[placeholder],[title],[alt]")].flatMap((el) =>
      ["aria-label", "placeholder", "title", "alt"].map((a) => el.getAttribute(a) ?? "")
    );
    const meta = [...document.querySelectorAll('meta[name="description"]')].map(
      (m) => m.getAttribute("content") ?? ""
    );
    return {
      text: clone.querySelector("body")?.textContent ?? "",
      attrs: attrs.filter(Boolean),
      head: [document.title, ...meta],
    };
  });
}

// Strings that only render once the mobile menu is open; covered by the responsive suite.
const RENDERED_LATER = new Set(["nav.menuTitle"]);
// Sections that render on other pages (log in, sign up, the signed-in app), not on the home page.
// dataStatus is the app's loading and error lines, shown only while it talks to the backend.
const OTHER_PAGES = ["auth.", "appNav.", "settings.", "stockStatus.", "dashboard.", "products.", "sales.", "stock.", "team.", "join.", "common.", "search.", "errorPages.", "dataStatus.", "apply.", "admin.", "billing.", "adminBilling.", "assistant.", "adminAssistant.", "emailLink."];
const LATIN_ALLOWED_IN_AR = ["app.daftr.com/dashboard", "hello@daftr.app", "you@example.com"];

for (const lang of ["en", "ar", "fr"] as const) {
  test.describe(`${lang} locale`, () => {
    test("sets lang and text direction on <html>", async ({ page }) => {
      await page.goto(`/${lang}`);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    });

    test("renders every string from its locale file", async ({ page }) => {
      await page.goto(`/${lang}`);
      const { text, attrs, head } = await renderedText(page);
      const haystack = [text, ...attrs, ...head].join("\n").replace(/\s+/g, " ");
      const missing = flattenStrings(dictionaries[lang])
        .filter((l) => !RENDERED_LATER.has(l.path))
        .filter((l) => !OTHER_PAGES.some((prefix) => l.path.startsWith(prefix)))
        .filter((l) => !haystack.includes(l.value.replace(/\s+/g, " ")))
        .map((l) => `${l.path}: "${l.value}"`);
      expect(missing, "dictionary strings that never appear on the page").toEqual([]);
    });

    test("shows no text from the other language", async ({ page }) => {
      await page.goto(`/${lang}`);
      const { text, attrs, head } = await renderedText(page);
      const all = [text, ...attrs, ...head].join("\n");

      if (lang === "en") {
        expect(all.match(/[؀-ۿ]+/g) ?? [], "Arabic text on the English page").toEqual([]);
      } else if (lang === "fr") {
        expect(all.match(/[؀-ۿ]+/g) ?? [], "Arabic text on the French page").toEqual([]);
        // French shares the Latin alphabet, so look for English sentences instead: any home-page
        // string whose French differs must not show in English.
        const french = new Map(flattenStrings(fr).map((l) => [l.path, l.value]));
        const english = flattenStrings(en)
          .filter((l) => !OTHER_PAGES.some((prefix) => l.path.startsWith(prefix)) && !RENDERED_LATER.has(l.path))
          .filter((l) => l.value !== french.get(l.path) && l.value.length > 3)
          // Whole words only: "Import" is part of the French "Importer".
          .filter((l) => new RegExp(`(?<![\\p{L}])${l.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u").test(all))
          .map((l) => `${l.path}: "${l.value}"`);
        expect(english, "English left on the French page").toEqual([]);
      } else {
        let stripped = all;
        for (const allowed of LATIN_ALLOWED_IN_AR) stripped = stripped.split(allowed).join("");
        expect(stripped.match(/[A-Za-z]{2,}/g) ?? [], "English words on the Arabic page").toEqual([]);
      }
    });
  });
}

test("root redirects to English by default", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/en$/);
});

test("root redirects to French for French browsers", async ({ browser }) => {
  const context = await browser.newContext({ locale: "fr-FR", extraHTTPHeaders: { "accept-language": "fr-FR,fr;q=0.9,en;q=0.5" } });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page).toHaveURL(/\/fr$/);
  await context.close();
});

test("root redirects to Arabic for Arabic browsers", async ({ browser }) => {
  const context = await browser.newContext({ locale: "ar-LB", extraHTTPHeaders: { "accept-language": "ar-LB,ar;q=0.9" } });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page).toHaveURL(/\/ar$/);
  await context.close();
});

test("unknown locales return 404", async ({ page }) => {
  const response = await page.goto("/de");
  expect(response?.status()).toBe(404);
});

test("the language menu lists every language with its flag, and moves between them", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/en");
  // The button shows the current language and its flag.
  const button = page.getByTestId("language-switcher").first();
  await expect(button).toContainText("English");
  await expect(button.locator("svg[data-flag='en']")).toHaveCount(1);

  await button.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["English", "العربية", "Français"]);
  // Flags: the United States for English, Lebanon for Arabic, France for French.
  for (const lang of ["en", "ar", "fr"]) {
    await expect(menu.getByTestId(`language-option-${lang}`).locator(`svg[data-flag='${lang}']`)).toHaveCount(1);
  }
  await expect(menu.getByTestId("language-option-en")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused(); // back on the button

  await switchLanguage(page, "ar");
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await switchLanguage(page, "fr");
  await expect(page).toHaveURL(/\/fr$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(fr.hero.titleLead);
  await switchLanguage(page, "en");
  await expect(page).toHaveURL(/\/en$/);
});

test("changing language fades between the two, and keeps dark mode", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/en/dashboard");
  // Count the fades: the old page's picture fading out and the new one fading in.
  await page.evaluate(() => {
    const real = document.startViewTransition.bind(document);
    Object.assign(window, { fades: [] as string[] });
    document.startViewTransition = ((update: ViewTransitionUpdateCallback) => {
      const transition = real(update);
      transition.ready.then(() =>
        requestAnimationFrame(() =>
          (window as unknown as { fades: string[] }).fades.push(
            ...document
              .getAnimations()
              .map((animation) => (animation.effect as KeyframeEffect | null)?.pseudoElement ?? "")
              .filter((name) => name.endsWith("(root)"))
          )
        )
      );
      return transition;
    }) as typeof document.startViewTransition;
  });
  await switchLanguage(page, "fr");
  await expect(page).toHaveURL("/fr/dashboard");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { fades: string[] }).fades))
    .toEqual(expect.arrayContaining(["::view-transition-old(root)", "::view-transition-new(root)"]));
  // React writes <html>'s attributes afresh for the new language: the theme must survive that.
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("with reduced motion, changing language is instant", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/en/products");
  await page.evaluate(() => {
    Object.assign(window, { transitions: 0 });
    const real = document.startViewTransition.bind(document);
    document.startViewTransition = ((update: ViewTransitionUpdateCallback) => {
      (window as unknown as { transitions: number }).transitions += 1;
      return real(update);
    }) as typeof document.startViewTransition;
  });
  await switchLanguage(page, "ar");
  await expect(page).toHaveURL("/ar/products");
  expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBe(0);
});
