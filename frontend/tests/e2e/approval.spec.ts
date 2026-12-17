/*
 * Business approval: the application page (/[lang]/apply) and the God dashboard (/[lang]/admin).
 *
 * Sample builds keep both in memory: the business starts "applying", and the God dashboard has
 * two pending businesses, one approved and one suspended (lib/admin-api.ts).
 * - Apply: each field's check, then sending moves to "being reviewed".
 * - God dashboard: tabs with counts, search, a business's details with Call and WhatsApp,
 *   approving, declining with a reason (asked in a modal), suspending and un-suspending.
 * - New business: each field's check, an email already used, then the login details and the business.
 * - Phones: both pages fit, with 44px tap targets. Every language is covered.
 */

import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { failedPasswordRules } from "../../components/auth/validation";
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

    test("creates a business that's ready to use, and shows the login details once", async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const c = g.create;
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`/${lang}/admin`);
      await page.getByRole("button", { name: c.button }).click();
      const modal = page.getByRole("dialog");
      const field = (label: string) => modal.getByLabel(label, { exact: true });

      // A strong password is ready; the refresh button makes another.
      const first = await field(c.passwordLabel).inputValue();
      expect(failedPasswordRules(first, "lina@shop.com")).toEqual([]);
      await modal.getByRole("button", { name: c.newPassword }).click();
      const password = await field(c.passwordLabel).inputValue();
      expect(password).not.toBe(first);

      await modal.getByRole("button", { name: c.submit, exact: true }).click();
      await expect(modal.getByText(c.errors.name)).toBeVisible();
      await expect(modal.getByText(c.errors.email)).toBeVisible();
      await expect(field(c.nameLabel)).toBeFocused();

      await field(c.nameLabel).fill("Lina Flowers");
      await field(c.emailLabel).fill("lina@shop.com");
      await field(c.passwordLabel).fill("short");
      await modal.getByRole("button", { name: c.submit, exact: true }).click();
      await expect(modal.getByText(c.errors.password)).toBeVisible();
      await field(c.passwordLabel).fill(password);

      await field(c.emailLabel).fill("buzzy.beans@example.com");
      await modal.getByRole("button", { name: c.submit, exact: true }).click();
      await expect(modal.getByText(c.errors.emailTaken)).toBeVisible();

      await field(c.emailLabel).fill("lina@shop.com");
      const audit = await auditLayout(page, { minTarget: 44, scope: "[role=dialog]" });
      expect(audit.overflowingText).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
      await modal.getByRole("button", { name: c.submit, exact: true }).click();

      await expect(modal.getByText(fill(c.doneTitle, { business: "Lina Flowers" }))).toBeVisible();
      await expect(modal).toContainText(password);
      await modal.getByRole("button", { name: c.copy }).click();
      await expect(modal.getByText(c.copied)).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      for (const part of [`/${lang}/login`, "lina@shop.com", password]) expect(copied).toContain(part);

      await modal.getByRole("button", { name: c.done, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Lina Flowers" })).toBeVisible();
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

/*
 * Subscriptions (Part 2): Settings > Plan and payments, and payments in the God dashboard.
 * The sample shop is on Business with two payments; in the God dashboard Pharmacie Nour's
 * Business plan ends in 5 days (lib/billing-api.ts, lib/admin-api.ts).
 */
for (const lang of languages) {
  const dict = dictionaries[lang];
  const b = dict.billing;
  const ab = dict.adminBilling;
  const g = dict.admin;

  test.describe(`plan and payments (${lang})`, () => {
    test("Settings lists it; the page shows the plan, its end date and the payments", async ({ page }) => {
      await page.goto(`/${lang}/settings`);
      await page.getByRole("link", { name: new RegExp(b.title) }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/settings/plan$`));
      await expect(page.getByRole("heading", { level: 1, name: b.title })).toBeVisible();
      await expect(page.getByText(b.plans.business, { exact: true })).toBeVisible();
      await expect(page.getByText(b.renewNote)).toBeVisible();
      await expect(page.getByTestId("payments").getByRole("listitem")).toHaveCount(2);
      await expect(page.getByTestId("payments")).toContainText(b.methods.whish);
    });

    test("fits a phone", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`/${lang}/settings/plan`);
      await expect(page.getByTestId("payments")).toBeVisible();
      const audit = await auditLayout(page, { minTarget: 44, scope: "main" });
      expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
      expect(audit.overflowingText).toEqual([]);
    });
  });

  test.describe(`God dashboard payments (${lang})`, () => {
    test("Renewals lists plans about to end", async ({ page }) => {
      await page.goto(`/${lang}/admin`);
      const tab = page.getByRole("tab", { name: new RegExp(ab.tabRenewals) });
      await expect(tab).toContainText("1");
      await tab.click();
      await expect(page.getByTestId("renewals").getByRole("button", { name: /Pharmacie Nour/ })).toBeVisible();
      // No search on this tab.
      await expect(page.getByPlaceholder(g.searchPlaceholder)).toHaveCount(0);
    });

    test("records a payment (checked first), then voids it", async ({ page }) => {
      await page.goto(`/${lang}/admin`);
      await page.getByRole("tab", { name: new RegExp(g.tabs.approved) }).click();
      await page.getByRole("button", { name: /Pharmacie Nour/ }).click();
      await expect(page.getByTestId("admin-payments").getByRole("listitem")).toHaveCount(1);
      const before = await page.getByTestId("paid-until").textContent();

      await page.getByRole("button", { name: ab.recordPayment }).click();
      const modal = page.getByRole("dialog", { name: ab.recordTitle });
      await modal.getByRole("button", { name: ab.save }).click();
      await expect(modal.getByText(ab.errors.amount)).toBeVisible();

      await modal.getByLabel(ab.amountLabel).fill("20");
      await choose(page, modal.getByLabel(ab.methodLabel), ab.methods.omt);
      await modal.getByLabel(ab.referenceLabel).fill("OMT-9001");
      await modal.getByRole("button", { name: ab.save }).click();
      await expect(modal).toBeHidden();
      await expect(page.getByTestId("admin-payments").getByRole("listitem")).toHaveCount(2);
      await expect(page.getByTestId("admin-payments")).toContainText("OMT-9001");
      // Paying early for the same plan moves the end date later.
      await expect(page.getByTestId("paid-until")).not.toHaveText(before ?? "");

      // Only the newest payment has Void.
      await expect(page.getByRole("button", { name: ab.voidAction, exact: true })).toHaveCount(1);
      await page.getByRole("button", { name: ab.voidAction, exact: true }).click();
      const confirm = page.getByRole("dialog", { name: ab.voidTitle });
      await confirm.getByLabel(ab.voidReason).fill("Typed twice");
      await confirm.getByRole("button", { name: ab.voidConfirm }).click();
      await expect(page.getByTestId("admin-payments")).toContainText(fill(ab.voidedWith, { reason: "Typed twice" }));
      await expect(page.getByTestId("paid-until")).toHaveText(before ?? "");
    });

    test("a pending business can't be paid for yet", async ({ page }) => {
      await page.goto(`/${lang}/admin`);
      await page.getByRole("button", { name: /Buzzy Beans/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Buzzy Beans" })).toBeVisible();
      await expect(page.getByRole("button", { name: ab.recordPayment })).toHaveCount(0);
    });
  });
}
