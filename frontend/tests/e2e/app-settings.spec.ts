/*
 * The signed-in app frame (navbar) and the settings pages.
 *
 * - Phones and tablets get the top bar and five bottom tabs (Home, Categories, Products, Sales,
 *   Account); from 1024px the side rail instead, with the same five. The top bar has no account button.
 * - The current section is marked for screen readers too: Account on settings and its pages.
 * - Settings lists Your profile and Your business; each opens its own page with one form.
 * - Field errors follow Ledger: message under the field, focus moved to it, cleared on typing.
 * - Every page fits a 375px phone with 44px tap targets, and the Arabic pages have no English left.
 */

import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { auditLayout } from "./helpers";

const dictionaries = { en, ar } as const;
const languages = ["en", "ar"] as const;
const settingsPages = ["settings", "settings/profile", "settings/business", "settings/team", "settings/invitations"];

for (const lang of languages) {
  const t = dictionaries[lang];

  test.describe(`${lang}: app navbar on phones`, () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("top bar and five tabs, with Account marked on settings", async ({ page }) => {
      await page.goto(`/${lang}/settings`);
      // The rail is hidden at this size, so the tabs are the only visible main navigation.
      const tabs = page.getByRole("navigation", { name: t.appNav.label });
      await expect(tabs).toHaveCount(1);
      await expect(tabs.getByRole("link")).toHaveText([
        t.appNav.home,
        t.appNav.categories,
        new RegExp(`^${t.appNav.products}`), // followed by how many need attention
        t.appNav.sales,
        t.appNav.account,
      ]);
      const account = tabs.getByRole("link", { name: t.appNav.account });
      await expect(account).toHaveAttribute("href", `/${lang}/settings`);
      await expect(account).toHaveAttribute("aria-current", "page");

      // The top bar keeps the shop, the language and the theme buttons; Account is only a tab now.
      const bar = page.getByRole("banner");
      await expect(bar.getByText(t.appNav.sampleShopName)).toBeVisible();
      await expect(bar.getByTestId("language-switcher")).toBeVisible();
      await expect(bar.getByTestId("theme-toggle")).toBeVisible();
      await expect(page.getByRole("link", { name: t.appNav.account })).toHaveCount(1);

      // Account stays marked on the pages inside Settings.
      await page.goto(`/${lang}/settings/profile`);
      await expect(account).toHaveAttribute("aria-current", "page");
    });

    for (const path of settingsPages) {
      test(`/${lang}/${path} fits a phone`, async ({ page }) => {
        await page.goto(`/${lang}/${path}`);
        const audit = await auditLayout(page, { minTarget: 44 });
        expect(audit.pageOverflow.scrollWidth).toBe(audit.pageOverflow.clientWidth);
        expect(audit.leaking).toEqual([]);
        expect(audit.overflowingText).toEqual([]);
        expect(audit.smallTargets).toEqual([]);
        expect(audit.smallText).toEqual([]);
        expect(audit.smallInputs).toEqual([]);
      });
    }
  });

  test.describe(`${lang}: app navbar from 1024px`, () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test("side rail instead of the phone bars, with Account marked on settings", async ({ page }) => {
      await page.goto(`/${lang}/settings/profile`);
      const rail = page.getByRole("navigation", { name: t.appNav.label });
      await expect(rail).toHaveCount(1);
      await expect(rail.getByRole("link", { name: t.appNav.account })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("banner")).toHaveCount(0);
    });
  });

  test.describe(`${lang}: settings`, () => {
    test("the list opens each settings page, and the breadcrumb returns to it", async ({ page }) => {
      await page.goto(`/${lang}/settings`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.settings.heading);

      await page.getByRole("link", { name: t.settings.profile.title }).click();
      await expect(page).toHaveURL(`/${lang}/settings/profile`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.settings.profile.title);

      await page.getByRole("navigation", { name: t.common.breadcrumb }).getByRole("link", { name: t.settings.heading }).click();
      await expect(page).toHaveURL(`/${lang}/settings`);

      await page.getByRole("link", { name: t.settings.business.title }).click();
      await expect(page).toHaveURL(`/${lang}/settings/business`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.settings.business.title);
    });

    test("profile: saving an empty name shows the error on the field and clears it on typing", async ({ page }) => {
      await page.goto(`/${lang}/settings/profile`);
      const name = page.getByLabel(t.settings.profile.nameLabel);
      await name.fill("");
      await page.getByRole("button", { name: t.settings.profile.save }).click();

      await expect(name).toBeFocused();
      await expect(name).toHaveAttribute("aria-invalid", "true");
      await expect(page.getByText(t.settings.profile.nameRequired)).toBeVisible();

      await name.fill("R");
      await expect(name).not.toHaveAttribute("aria-invalid");
    });

    test("business: brand colour is a radio group, teal first, and arrow keys move the choice", async ({ page }) => {
      await page.goto(`/${lang}/settings/business`);
      const { teal, blue } = t.settings.business.colours;
      await expect(page.getByRole("radio")).toHaveCount(3);
      await expect(page.getByRole("radio", { name: teal })).toBeChecked();

      await page.getByRole("radio", { name: teal }).focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("radio", { name: blue })).toBeChecked();
    });
  });
}

test.describe("ar: settings pages are fully translated", () => {
  for (const path of settingsPages) {
    test(`/ar/${path} has no English left`, async ({ page }) => {
      await page.goto(`/ar/${path}`);
      const text = await page.evaluate(() => {
        const copy = document.body.cloneNode(true) as HTMLElement;
        // The language switcher names the other language in that language ("English" on the Arabic page) on purpose; it is marked data-i18n-ignore.
        copy.querySelectorAll("[data-i18n-ignore], script, style").forEach((element) => element.remove());
        const labels = [...copy.querySelectorAll("[aria-label]")].map((element) => element.getAttribute("aria-label"));
        return [copy.textContent ?? "", ...labels, document.title].join("\n");
      });
      // Email addresses (the sample profile's, and the people on the Team page) are the same in both languages.
      const latin = text.replace(/\S+@\S+\.\w+/g, "").match(/[A-Za-z]+/g) ?? [];
      expect(latin).toEqual([]);
    });
  }
});
