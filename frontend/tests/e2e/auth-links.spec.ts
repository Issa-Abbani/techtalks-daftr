/*
 * The homepage's sign in / sign up buttons, and the pages they lead to.
 *
 * - Every Sign in control goes to /[lang]/login and every sign-up control to
 *   /[lang]/signup, always in the language the visitor is reading.
 * - The log in, sign up, forgot password, choose a new password and verify email pages are fully
 *   translated, and their language switcher keeps you on the same page.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { switchLanguage } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;

/** The auth pages, with the heading each one should show. */
const authPages = [
  { path: "login", heading: (lang: "en" | "ar") => dictionaries[lang].auth.login.heading },
  { path: "signup", heading: (lang: "en" | "ar") => dictionaries[lang].auth.signup.heading },
  { path: "forgot-password", heading: (lang: "en" | "ar") => dictionaries[lang].auth.resetPassword.heading },
  { path: "reset-password", heading: (lang: "en" | "ar") => dictionaries[lang].auth.resetPassword.newPasswordHeading },
  { path: "verify-email", heading: (lang: "en" | "ar") => dictionaries[lang].auth.verifyEmail.heading },
];

/** Visible text and screen-reader labels, minus parts marked as intentionally in another language. */
async function textOnPage(page: Page) {
  return page.evaluate(() => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[data-i18n-ignore], script, style").forEach((element) => element.remove());
    const labels = [...copy.querySelectorAll("[aria-label],[placeholder],[title]")].flatMap((element) =>
      ["aria-label", "placeholder", "title"].map((name) => element.getAttribute(name) ?? "")
    );
    return [copy.textContent ?? "", ...labels, document.title].join("\n");
  });
}

/** Text that is the same in both languages, so it may appear on the Arabic pages. */
const LATIN_ALLOWED_IN_ARABIC = [en.auth.fields.emailPlaceholder];

for (const lang of languages) {
  const otherLang = lang === "en" ? "ar" : "en";
  const nav = dictionaries[lang].nav;

  test.describe(`${lang}: homepage buttons`, () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test("every sign in and sign up control points at the right page in this language", async ({ page }) => {
      await page.goto(`/${lang}`);

      // Header Sign in + footer Sign in.
      await expect(page.locator(`a[href="/${lang}/login"]`)).toHaveCount(2);
      // Header Get started, hero, three pricing plans, footer banner, footer Sign up.
      await expect(page.locator(`a[href="/${lang}/signup"]`)).toHaveCount(7);
      // Nothing points at the other language's auth pages.
      await expect(page.locator(`a[href^="/${otherLang}/login"], a[href^="/${otherLang}/signup"]`)).toHaveCount(0);

      // The only <button>s left are the ones that aren't links on purpose: the language menus
      // (header and footer), theme toggle, mobile menu button, and the contact form's send button.
      const buttons = await page.locator("button").evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("data-testid") ?? element.getAttribute("type") ?? "")
      );
      expect(buttons.sort()).toEqual(["button", "language-switcher", "language-switcher", "mobile-menu-button", "theme-toggle"].sort());
    });

    test("header Sign in opens the log in page in the same language", async ({ page }) => {
      await page.goto(`/${lang}`);
      await page.locator("header").getByRole("link", { name: nav.signIn }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/login$`));
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(dictionaries[lang].auth.login.heading);
    });

    test("hero and pricing buttons open the sign up page in the same language", async ({ page }) => {
      await page.goto(`/${lang}`);
      await page.getByRole("link", { name: dictionaries[lang].hero.primaryCta }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/signup$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(dictionaries[lang].auth.signup.heading);

      await page.goto(`/${lang}#pricing`);
      const popularPlan = dictionaries[lang].pricing.plans[1];
      await page.getByRole("link", { name: popularPlan.cta }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/signup$`));
    });
  });

  test(`${lang}: mobile menu Sign in opens the log in page`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/${lang}`);
    await page.getByTestId("mobile-menu-button").click();
    await page.getByTestId("mobile-menu").getByRole("link", { name: nav.signIn }).click();
    await expect(page).toHaveURL(new RegExp(`/${lang}/login$`));
  });

  test.describe(`${lang}: auth pages are fully translated`, () => {
    for (const authPage of authPages) {
      test(`/${lang}/${authPage.path}`, async ({ page }) => {
        await page.goto(`/${lang}/${authPage.path}`);

        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(authPage.heading(lang));

        const text = await textOnPage(page);
        if (lang === "en") {
          expect(text.match(/[؀-ۿ]+/g) ?? [], "Arabic text on an English page").toEqual([]);
        } else {
          let withoutAllowed = text;
          for (const allowed of LATIN_ALLOWED_IN_ARABIC) withoutAllowed = withoutAllowed.split(allowed).join("");
          expect(withoutAllowed.match(/[A-Za-z]{2,}/g) ?? [], "English words on an Arabic page").toEqual([]);
        }
      });
    }
  });

  test(`${lang}: the language switcher on an auth page keeps you on that page`, async ({ page }) => {
    await page.goto(`/${lang}/login`);
    await switchLanguage(page, otherLang);
    await expect(page).toHaveURL(new RegExp(`/${otherLang}/login$`));
    await expect(page.locator("html")).toHaveAttribute("lang", otherLang);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(dictionaries[otherLang].auth.login.heading);
  });
}

test.describe("auth pages fit small phones with the language switcher added", () => {
  for (const width of [280, 390]) {
    for (const lang of languages) {
      test(`${lang} @ ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        for (const authPage of authPages) {
          await page.goto(`/${lang}/${authPage.path}`);
          const { scrollWidth, clientWidth } = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          expect(scrollWidth, `/${lang}/${authPage.path} scrolls sideways`).toBeLessThanOrEqual(clientWidth);

          // Logo and switcher share one row.
          const logo = (await page.getByRole("link", { name: dictionaries[lang].brand }).boundingBox())!;
          const switcher = (await page.getByTestId("language-switcher").boundingBox())!;
          expect(Math.abs(logo.y + logo.height / 2 - (switcher.y + switcher.height / 2)), "switcher wrapped below the logo").toBeLessThan(4);
        }
      });
    }
  }
});
