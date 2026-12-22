/*
 * Responsiveness of every page outside the homepage (the homepage has responsive.spec.ts):
 * the signed-in app (dashboard, products, settings) and the auth pages (log in, sign up, ...).
 *
 * Every page, at 14 screen sizes, in English and Arabic:
 * - no sideways scrolling and nothing sticking out past the screen edge
 * - text fits its box, nothing under 12px, form fields at least 16px (iPhones zoom below that)
 * - tap targets at least 44px on touch-size screens, 24px on desktop
 * - the language switcher and light/dark button are there, and the app's top bar stays one row
 * Plus: the switcher keeps you on the same page, the theme choice carries across pages, and the
 * products and sales modals, and the New sale page with products in it, fit small and landscape phones.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { auditLayout, switchLanguage } from "./helpers";

const dictionaries = { en, ar, fr } as const;
const languages = ["en", "ar", "fr"] as const;

const viewports = [
  { name: "fold", width: 280, height: 653 },
  { name: "small-phone", width: 320, height: 568 },
  { name: "android", width: 360, height: 740 },
  { name: "iphone-se", width: 375, height: 667 },
  { name: "iphone", width: 390, height: 844 },
  { name: "large-phone", width: 430, height: 932 },
  { name: "phone-landscape-small", width: 568, height: 320 },
  { name: "phone-landscape", width: 844, height: 390 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "tablet-landscape", width: 1024, height: 768 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "desktop", width: 1440, height: 900 },
  { name: "full-hd", width: 1920, height: 1080 },
  { name: "qhd", width: 2560, height: 1440 },
];

const LG = 1024; // from here the app shows the side rail instead of the top bar and tabs
const TOP_BAR_HEIGHT = 56;

const appPages = [
  "dashboard",
  "products",
  "products/milk",
  "products/stock",
  "categories",
  "sales",
  "sales/new",
  "settings",
  "settings/profile",
  "settings/business",
  "settings/team",
  "settings/invitations",
];
const authPages = ["login", "signup", "forgot-password", "reset-password", "verify-email", "join"];

/** Every responsiveness problem on the current page, as readable lines ("" when all is well). */
async function problemsOnPage(page: Page, where: string, width: number) {
  const audit = await auditLayout(page, { minTarget: width < LG ? 44 : 24 });
  const problems: string[] = [];
  if (audit.pageOverflow.scrollWidth > audit.pageOverflow.clientWidth) {
    problems.push(`${where}: page is ${audit.pageOverflow.scrollWidth}px wide on a ${audit.pageOverflow.clientWidth}px screen`);
  }
  for (const [kind, list] of Object.entries({
    "sticks out past the screen": audit.leaking,
    "text doesn't fit": audit.overflowingText,
    "text under 12px": audit.smallText,
    "form field under 16px": audit.smallInputs,
    "tap target too small": audit.smallTargets,
  })) {
    for (const item of list) problems.push(`${where}: ${kind}: ${item}`);
  }
  return problems;
}

for (const lang of languages) {
  for (const vp of viewports) {
    test.describe(`${lang} @ ${vp.name} ${vp.width}x${vp.height}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test("app pages fit the screen, with the language and theme buttons on hand", async ({ page }) => {
        const problems: string[] = [];
        for (const path of appPages) {
          await page.goto(`/${lang}/${path}`);
          const where = `/${lang}/${path}`;
          problems.push(...(await problemsOnPage(page, where, vp.width)));

          // Exactly one switcher and one theme button showing: the top bar's or the rail's.
          await expect(page.getByTestId("language-switcher").locator("visible=true"), where).toHaveCount(1);
          await expect(page.getByTestId("theme-toggle").locator("visible=true"), where).toHaveCount(1);

          if (vp.width < LG) {
            const bar = await page.locator("header").first().boundingBox();
            if (bar && Math.round(bar.height) > TOP_BAR_HEIGHT + 1) {
              problems.push(`${where}: top bar wrapped to ${Math.round(bar.height)}px tall`);
            }
          }
        }
        expect(problems).toEqual([]);
      });

      test("auth pages fit the screen", async ({ page }) => {
        const problems: string[] = [];
        for (const path of authPages) {
          await page.goto(`/${lang}/${path}`);
          problems.push(...(await problemsOnPage(page, `/${lang}/${path}`, vp.width)));
        }
        expect(problems).toEqual([]);
      });
    });
  }

  for (const width of [390, 1280]) {
    test(`${lang} @ ${width}px: the language switcher keeps you on the same app page`, async ({ page }) => {
      // 24 page loads: about 15s alone, but over the default 30s when the whole suite runs in parallel.
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 900 });
      const other = lang === "en" ? "ar" : "en";
      for (const path of appPages) {
        await page.goto(`/${lang}/${path}`);
        await switchLanguage(page, other);
        await expect(page).toHaveURL(new RegExp(`/${other}/${path}$`));
        await expect(page.locator("html")).toHaveAttribute("lang", other);
        await expect(page.locator("html")).toHaveAttribute("dir", other === "ar" ? "rtl" : "ltr");
      }
    });

    test(`${lang} @ ${width}px: the light/dark button switches the theme and it stays on other pages`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto(`/${lang}/dashboard`);
      await expect(page.locator("html")).not.toHaveClass(/dark/);

      const toggle = page.getByTestId("theme-toggle").locator("visible=true");
      await expect(toggle).toHaveAccessibleName(dictionaries[lang].nav.toggleTheme);
      await toggle.click();
      await expect(page.locator("html")).toHaveClass(/dark/);

      await page.goto(`/${lang}/products`);
      await expect(page.locator("html")).toHaveClass(/dark/);
      await page.getByTestId("theme-toggle").locator("visible=true").click();
      await expect(page.locator("html")).not.toHaveClass(/dark/);
    });
  }

  test(`${lang}: the language menu opens even when it's pressed before the page has finished loading`, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/_next/static/**/*.js", async (route) => {
      await held;
      await route.continue();
    });
    // The checkout moves to its search box when it starts, which mustn't close the menu.
    await page.goto(`/${lang}/sales/new`, { waitUntil: "commit" });
    await page.getByTestId("language-switcher").locator("visible=true").first().click();
    await expect(page.getByTestId("language-option-fr")).toBeHidden(); // nothing runs yet
    release();
    await expect(page.getByTestId("language-option-fr")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("language-option-fr")).toBeVisible();
  });

  test(`${lang}: app pages fit in dark mode too`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const problems: string[] = [];
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of appPages) {
        await page.goto(`/${lang}/${path}`);
        await expect(page.locator("html")).toHaveClass(/dark/);
        problems.push(...(await problemsOnPage(page, `/${lang}/${path} dark @ ${width}px`, width)));
      }
    }
    expect(problems).toEqual([]);
  });

  for (const vp of [
    { width: 280, height: 653 },
    { width: 568, height: 320 },
    { width: 844, height: 390 },
  ]) {
    test(`${lang} @ ${vp.width}x${vp.height}: product modals fit and every control can be reached`, async ({ page }) => {
      const t = dictionaries[lang].products;
      await page.setViewportSize(vp);
      await page.goto(`/${lang}/products`);

      for (const open of [
        () => page.getByRole("button", { name: t.add }).first().click(),
        async () => {
          // One product is deleted at once, with Undo; several ask first.
          await page.getByRole("checkbox", { name: t.selectAll }).check();
          await page.getByRole("button", { name: t.deleteSelected }).click();
        },
      ]) {
        await open();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        const box = (await dialog.boundingBox())!;
        expect(box.x, "modal off the left edge").toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, "modal off the right edge").toBeLessThanOrEqual(vp.width);
        expect(box.y + box.height, "modal taller than the screen").toBeLessThanOrEqual(vp.height);

        // Every button and field inside can be scrolled to and fully seen.
        for (const control of await dialog.locator("button, input, select").all()) {
          await control.scrollIntoViewIfNeeded();
          const r = (await control.boundingBox())!;
          expect(r.y, "control above the screen").toBeGreaterThanOrEqual(-1);
          expect(r.y + r.height, "control below the screen").toBeLessThanOrEqual(vp.height + 1);
        }
        const audit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
        expect(audit.smallTargets).toEqual([]);
        expect(audit.overflowingText).toEqual([]);

        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
    });

    test(`${lang} @ ${vp.width}x${vp.height}: the cancel-sale modal fits and every control can be reached`, async ({ page }) => {
      const t = dictionaries[lang].sales;
      await page.setViewportSize(vp);
      await page.goto(`/${lang}/sales`);

      await page.getByRole("button", { name: new RegExp(`^${t.cancelLabel.split("{")[0]}`) }).locator("visible=true").first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.x, "modal off the left edge").toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, "modal off the right edge").toBeLessThanOrEqual(vp.width);
      expect(box.y + box.height, "modal taller than the screen").toBeLessThanOrEqual(vp.height);

      for (const control of await dialog.locator("button, input, select, textarea").all()) {
        await control.scrollIntoViewIfNeeded();
        const r = (await control.boundingBox())!;
        expect(r.y, "control above the screen").toBeGreaterThanOrEqual(-1);
        expect(r.y + r.height, "control below the screen").toBeLessThanOrEqual(vp.height + 1);
      }
      const audit = await auditLayout(page, { minTarget: 44, scope: '[role="dialog"]' });
      expect(audit.smallTargets).toEqual([]);
      expect(audit.overflowingText).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    test(`${lang} @ ${vp.width}x${vp.height}: the New sale page with products in it fits`, async ({ page }) => {
      const t = dictionaries[lang].sales.checkout;
      await page.setViewportSize(vp);
      await page.goto(`/${lang}/sales/new`);

      // Two products (water and croissant, by barcode) and the time field open.
      const finder = page.getByRole("combobox", { name: t.finderLabel });
      // The page focuses the scan box once React is running; a scan typed before that is lost.
      await expect(finder).toBeFocused();
      for (const code of ["5280000010031", "2000000000015"]) {
        await finder.fill(code);
        await finder.press("Enter");
      }
      await expect(page.locator("[data-line]")).toHaveCount(2);
      await page.getByRole("button", { name: t.changeTime }).click();

      expect(await problemsOnPage(page, `/${lang}/sales/new with products`, vp.width)).toEqual([]);
    });
  }
}
