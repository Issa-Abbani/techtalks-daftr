/*
 * Business approval: the application page (/[lang]/apply) and the God dashboard (/[lang]/admin).
 *
 * Sample builds keep both in memory: the business starts "applying", and the God dashboard has
 * two pending businesses, one approved and one suspended (lib/admin-api.ts).
 * - Apply: each field's check, then sending moves to "being reviewed".
 * - God dashboard: tabs with counts, search, a business's details with Call and WhatsApp,
 *   approving, declining with a reason (asked in a modal), suspending and un-suspending.
 * - Phones: both pages fit, with 44px tap targets. Every language is covered.
 */

import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { fill } from "../../lib/format";
import { auditLayout, choose } from "./helpers";

const dictionaries = { en, ar, fr } as const;
const languages = ["en", "ar", "fr"] as const;

for (const lang of languages) {
  const dict = dictionaries[lang];
  const a = dict.apply;
  const g = dict.admin;

  test.describe(`apply (${lang})`, () => {
    test("checks every field, then sends and shows the review notice", async ({ page }) => {
      await page.goto(`/${lang}/apply`);
      await expect(page.getByRole("heading", { level: 1, name: a.heading })).toBeVisible();

      await page.getByRole("button", { name: a.submit }).click();
      await expect(page.getByText(a.errors.ownerNameRequired)).toBeVisible();
      await expect(page.getByText(a.errors.phoneRequired)).toBeVisible();
      await expect(page.getByText(a.errors.businessTypeRequired)).toBeVisible();
      await expect(page.getByText(a.errors.cityRequired)).toBeVisible();
      // The first wrong field gets focus.
      await expect(page.getByLabel(a.ownerNameLabel)).toBeFocused();

      await page.getByLabel(a.ownerNameLabel).fill("Rami Haddad");
      await page.getByLabel(a.phoneLabel).fill("70 123 456");
      await page.getByRole("button", { name: a.submit }).click();
      await expect(page.getByText(a.errors.phoneInvalid)).toBeVisible();

      await page.getByLabel(a.phoneLabel).fill("+961 70 123 456");
      await choose(page, page.getByLabel(a.businessTypeLabel), a.businessTypes.cafe);
      await page.getByLabel(a.cityLabel).fill("Beirut");
      await page.getByRole("button", { name: a.submit }).click();

      await expect(page.getByRole("heading", { level: 1, name: a.pendingHeading })).toBeVisible();
      await expect(page.getByText(fill(a.pendingBody, { name: "Rami Haddad" }))).toBeVisible();
      await expect(page.getByRole("button", { name: a.logout })).toBeVisible();
    });

    test("fits a phone", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`/${lang}/apply`);
      await expect(page.getByRole("heading", { level: 1, name: a.heading })).toBeVisible();
      const audit = await auditLayout(page, { minTarget: 44, scope: "main" });
      expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
      expect(audit.leaking).toEqual([]);
      expect(audit.overflowingText).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
    });
  });

  test.describe(`God dashboard (${lang})`, () => {
    test("lists pending businesses first, with counts, and searches", async ({ page }) => {
      await page.goto(`/${lang}/admin`);
      await expect(page.getByRole("heading", { level: 1, name: g.heading })).toBeVisible();
      const pendingTab = page.getByRole("tab", { name: new RegExp(g.tabs.pending) });
      await expect(pendingTab).toHaveAttribute("aria-selected", "true");
      await expect(pendingTab).toContainText("2");
      await expect(page.getByRole("button", { name: /Buzzy Beans/ })).toBeVisible();
      await expect(page.getByRole("button", { name: /Mini Market Sami/ })).toBeVisible();

      await page.getByPlaceholder(g.searchPlaceholder).fill("96171");
      await expect(page.getByRole("button", { name: /Buzzy Beans/ })).toBeHidden();
      await expect(page.getByRole("button", { name: /Mini Market Sami/ })).toBeVisible();

      await page.getByPlaceholder(g.searchPlaceholder).fill("nobody here");
      await expect(page.getByText(fill(g.emptySearch, { search: "nobody here" }))).toBeVisible();
    });

    test("approves one business and declines another with a reason", async ({ page }) => {
      await page.goto(`/${lang}/admin`);
      await page.getByRole("button", { name: /Buzzy Beans/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Buzzy Beans" })).toBeVisible();
      await expect(page.getByRole("link", { name: g.call })).toHaveAttribute("href", "tel:+96170123456");
      await expect(page.getByRole("link", { name: g.whatsapp })).toHaveAttribute("href", "https://wa.me/96170123456");

      await page.getByRole("button", { name: g.approve, exact: true }).click();
      await expect(page.getByText(`${g.status}: ${g.tabs.approved}`)).toBeVisible();
      // Approved: suspending is the only decision left.
      await expect(page.getByRole("button", { name: g.suspend, exact: true })).toBeVisible();

      await page.getByRole("button", { name: g.back }).click();
      await page.getByRole("button", { name: /Mini Market Sami/ }).click();
      await page.getByRole("button", { name: g.decline, exact: true }).click();
      const modal = page.getByRole("dialog", { name: g.confirmDecline });
      await modal.getByLabel(g.reasonLabel).fill("We couldn't reach you");
      await modal.getByRole("button", { name: g.confirmDecline }).click();
      await expect(modal).toBeHidden();
      await expect(page.getByText(`${g.status}: ${g.tabs.declined}`)).toBeVisible();
      await expect(page.getByText(g.waitingForOwner)).toBeVisible();

      await page.getByRole("button", { name: g.back }).click();
      await expect(page.getByText(g.empty)).toBeVisible();
    });

    test("suspends with a reason and un-suspends", async ({ page }) => {
      await page.goto(`/${lang}/admin`);
      await page.getByRole("tab", { name: new RegExp(g.tabs.approved) }).click();
      await page.getByRole("button", { name: /Pharmacie Nour/ }).click();
      await page.getByRole("button", { name: g.suspend, exact: true }).click();
      const modal = page.getByRole("dialog", { name: g.confirmSuspend });
      await modal.getByLabel(g.reasonLabel).fill("Unpaid");
      await modal.getByRole("button", { name: g.confirmSuspend }).click();
      await expect(page.getByText(`${g.status}: ${g.tabs.suspended}`)).toBeVisible();
      await expect(page.getByText(fill(a.suspendedReason, { reason: "Unpaid" }))).toBeVisible();

      await page.getByRole("button", { name: g.unsuspend, exact: true }).click();
      await expect(page.getByText(`${g.status}: ${g.tabs.approved}`)).toBeVisible();
    });

    test("fits a phone", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`/${lang}/admin`);
      await expect(page.getByRole("button", { name: /Buzzy Beans/ })).toBeVisible();
      const audit = await auditLayout(page, { minTarget: 44, scope: "main" });
      expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
      expect(audit.leaking).toEqual([]);
      expect(audit.overflowingText).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
    });
  });
}
