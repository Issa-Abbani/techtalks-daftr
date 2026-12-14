/*
 * Settings > Invitations (/[lang]/settings/invitations) and joining a team (/[lang]/join).
 *
 * - The Invitations page: reached from Settings; the open invitations with when their links stop
 *   working; inviting someone (checks, then the link shown once, with Copy, WhatsApp and email);
 *   making a new link for an expired invitation; cancelling one after asking.
 * - Accepting an invitation: an invite link (/signup?invite=…) opens the Join page, which checks it
 *   with the backend (answered here by the test), shows the business, role and email, and joins
 *   with a password. Unknown or expired links, missing tokens and failed checks each say what to do.
 * - Phones: both pages and the invite modal fit, with 44px tap targets. Every language is covered.
 */

import { expect, test, type Page } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { fill, formatDate } from "../../lib/format";
import { sampleTeam } from "../../lib/sample-team";
import { auditLayout, choose } from "./helpers";

const dictionaries = { en, ar, fr } as const;
const languages = ["en", "ar", "fr"] as const;

/** Answers the Join page's invitation lookup like the backend would. */
async function answerLookup(page: Page, answer: { status: number; json?: unknown }) {
  const requests: unknown[] = [];
  await page.route("**/api/invitations/lookup", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: answer.status, json: answer.json ?? { message: "Not found" } });
  });
  return requests;
}

for (const lang of languages) {
  const dict = dictionaries[lang];
  const t = dict.team;
  const team = sampleTeam(dict as never);
  const roleName = (id: string) => team.roles.find((role) => role.id === id)!.name;
  const rows = (page: Page) => page.getByTestId("invitations").getByRole("listitem");
  const notice = (page: Page) => page.getByRole("status");
  const business = dict.appNav.sampleShopName;

  test.describe(`${lang}: the Invitations page`, () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test("Settings opens it; it lists the open invitations and when their links stop working", async ({ page }) => {
      await page.goto(`/${lang}/settings`);
      await page.locator(`a[href="/${lang}/settings/invitations"]`).click();
      await expect(page).toHaveURL(`/${lang}/settings/invitations`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(dict.settings.invitations.title);

      await expect(rows(page)).toHaveCount(team.invitations.length);
      const lina = rows(page).filter({ hasText: "lina@" });
      await expect(lina).toContainText(roleName("role-cashier"));
      await expect(lina).toContainText(fill(t.invitations.expires, { date: formatDate(lang, "2027-01-15") }));
      await expect(rows(page).filter({ hasText: "sami@" })).toContainText(t.invitations.expired);
    });

    test("inviting: checks the email and role, then the link is shown once, to copy, WhatsApp or email", async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.goto(`/${lang}/settings/invitations`);
      const inviteButton = page.getByRole("button", { name: t.invite });
      await inviteButton.click();
      const form = t.inviteForm;
      const dialog = page.getByRole("dialog", { name: form.title });
      const email = dialog.getByLabel(form.emailLabel, { exact: true });
      await expect(email).toBeFocused();

      await dialog.getByRole("button", { name: form.create }).click();
      await expect(dialog.getByText(form.errors.email.required)).toBeVisible();
      await expect(dialog.getByText(form.errors.roleRequired)).toBeVisible();
      await expect(email).toBeFocused();
      await email.fill("karim@buzzybeans.com");
      await choose(page, dialog.getByLabel(form.roleLabel, { exact: true }), roleName("role-cashier"));
      await dialog.getByRole("button", { name: form.create }).click();
      await expect(dialog.getByText(form.errors.email.member)).toBeVisible();

      await email.fill("New.Person@Shop.com");
      await dialog.getByRole("button", { name: form.create }).click();
      const linkDialog = page.getByRole("dialog", { name: fill(form.linkTitle, { person: "new.person@shop.com" }) });
      const link = linkDialog.getByLabel(form.linkLabel, { exact: true });
      await expect(link).toHaveValue(/\/signup\?invite=[0-9a-f]{32}$/);
      const url = await link.inputValue();

      // Ready-made messages: WhatsApp and email open with the link written in.
      const message = fill(form.shareText, { business, link: url });
      await expect(linkDialog.getByRole("link", { name: form.whatsApp })).toHaveAttribute(
        "href",
        `https://wa.me/?text=${encodeURIComponent(message)}`
      );
      await expect(linkDialog.getByRole("link", { name: form.whatsApp })).toHaveAttribute("target", "_blank");
      await expect(linkDialog.getByRole("link", { name: form.email })).toHaveAttribute(
        "href",
        `mailto:${encodeURIComponent("new.person@shop.com")}?subject=${encodeURIComponent(fill(form.emailSubject, { business }))}&body=${encodeURIComponent(message)}`
      );
      await linkDialog.getByRole("button", { name: form.copy }).click();
      await expect(linkDialog.getByText(form.copied)).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

      await linkDialog.getByRole("button", { name: form.done }).click();
      await expect(notice(page).getByText(fill(t.messages.invited, { person: "new.person@shop.com" }))).toBeFocused();
      await expect(rows(page).first()).toContainText("new.person@shop.com");
      await expect(rows(page).first()).toContainText(roleName("role-cashier"));

      // Opening again starts with the form, not the old link.
      await inviteButton.click();
      await expect(dialog.getByLabel(form.emailLabel, { exact: true })).toHaveValue("");
    });

    test("an expired invitation gets a new link; cancelling one asks first", async ({ page }) => {
      await page.goto(`/${lang}/settings/invitations`);
      await page.getByRole("button", { name: fill(t.invitations.newLink, { person: "sami@buzzybeans.com" }) }).click();
      const linkDialog = page.getByRole("dialog", { name: fill(t.inviteForm.linkTitle, { person: "sami@buzzybeans.com" }) });
      await expect(linkDialog.getByLabel(t.inviteForm.linkLabel, { exact: true })).toHaveValue(/\/signup\?invite=[0-9a-f]{32}$/);
      await linkDialog.getByRole("button", { name: t.inviteForm.done }).click();
      await expect(notice(page).getByText(fill(t.messages.newLink, { person: "sami@buzzybeans.com" }))).toBeFocused();
      // It works for 7 days again, and moves to the top.
      await expect(rows(page).first()).toContainText("sami@");
      await expect(rows(page).first()).not.toContainText(t.invitations.expired);

      const cancel = page.getByRole("button", { name: fill(t.invitations.cancel, { person: "lina@buzzybeans.com" }) });
      await cancel.click();
      const question = page.getByRole("dialog", { name: fill(t.cancelInvitation.title, { person: "lina@buzzybeans.com" }) });
      await expect(question.getByRole("button", { name: t.cancelInvitation.cancel })).toBeFocused();
      await page.keyboard.press("Enter"); // "Keep it"
      await expect(cancel).toBeFocused();
      await cancel.click();
      await question.getByRole("button", { name: t.cancelInvitation.confirm, exact: true }).click();
      await expect(notice(page).getByText(fill(t.messages.invitationCancelled, { person: "lina@buzzybeans.com" }))).toBeFocused();
      await expect(rows(page).filter({ hasText: "lina@" })).toHaveCount(0);
    });
  });

  test.describe(`${lang}: joining a team`, () => {
    const j = dict.join;
    const invitation = { email: "lina@buzzybeans.com", organizationName: "Buzzy Beans", roleName: roleName("role-cashier"), expiresAt: "2027-01-15T10:00:00Z" };

    test("an invite link opens the Join page with the business, role and email; a password joins", async ({ page }) => {
      const lookups = await answerLookup(page, { status: 200, json: invitation });
      let signup: unknown;
      await page.route("**/api/auth/signup", async (route) => {
        signup = route.request().postDataJSON();
        await route.fulfill({ status: 201, json: { message: "Check your email", user: { id: "user-1" }, session: null } });
      });

      // The link the backend makes, without a language: the visitor's language is added.
      await page.goto(`/${lang}/signup?invite=token-123`);
      await expect(page).toHaveURL(`/${lang}/join?invite=token-123`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(fill(j.heading, { business: "Buzzy Beans" }));
      await expect(page.getByText(fill(j.line, { role: invitation.roleName }))).toBeVisible();
      expect(lookups).toEqual([{ token: "token-123" }]); // in the body, not the address

      const email = page.getByLabel(dict.auth.fields.emailLabel, { exact: true });
      await expect(email).toHaveValue(invitation.email);
      await expect(email).toHaveAttribute("readonly", "");
      await expect(page.getByText(fill(j.expires, { date: formatDate(lang, "2027-01-15") }))).toBeVisible();

      const submit = page.getByRole("button", { name: fill(j.submit, { business: "Buzzy Beans" }) });
      const password = page.getByLabel(dict.auth.fields.passwordLabel, { exact: true });
      await submit.click();
      await expect(page.getByText(dict.auth.errors.passwordRequired)).toBeVisible();
      await expect(password).toBeFocused();
      await password.fill("short");
      await submit.click();
      await expect(page.getByText(dict.auth.errors.passwordWeak)).toBeVisible();

      await password.fill("Strong-Pass-2026");
      await submit.click();
      await expect(page).toHaveURL(`/${lang}/verify-email`);
      expect(signup).toEqual({ email: invitation.email, password: "Strong-Pass-2026", inviteToken: "token-123" });
    });

    test("an unknown or expired link, a link without its token, and a failed check each say what to do", async ({ page }) => {
      await answerLookup(page, { status: 404 });
      await page.goto(`/${lang}/join?invite=old-token`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(j.invalid.title);
      await expect(page.getByRole("link", { name: j.ownBusinessLink })).toHaveAttribute("href", `/${lang}/signup`);

      await page.goto(`/${lang}/join`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(j.missing.title);

      // A failed check offers to try again, and trying again can work.
      await page.unroute("**/api/invitations/lookup");
      let calls = 0;
      await page.route("**/api/invitations/lookup", async (route) => {
        calls += 1;
        await route.fulfill(calls === 1 ? { status: 500, json: { message: "Server error" } } : { status: 200, json: invitation });
      });
      await page.goto(`/${lang}/join?invite=token-123`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(j.failed.title);
      await page.getByRole("button", { name: j.failed.retry }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(fill(j.heading, { business: "Buzzy Beans" }));
    });

    test("the server's answer to joining shows on the form", async ({ page }) => {
      await answerLookup(page, { status: 200, json: invitation });
      await page.route("**/api/auth/signup", (route) =>
        route.fulfill({ status: 409, json: { message: "An account with this email already exists." } })
      );
      await page.goto(`/${lang}/join?invite=token-123`);
      await page.getByLabel(dict.auth.fields.passwordLabel, { exact: true }).fill("Strong-Pass-2026");
      await page.getByRole("button", { name: fill(j.submit, { business: "Buzzy Beans" }) }).click();
      // (Next.js keeps an empty alert of its own on every page for announcing new pages.)
      await expect(page.locator('form [role="alert"]')).toHaveText("An account with this email already exists.");
      await expect(page).toHaveURL(`/${lang}/join?invite=token-123`);
    });
  });

  test.describe(`${lang}: invitations on a phone`, () => {
    test("the Invitations page, its invite modal and the Join page fit small phones, with 44px tap targets", async ({ page }) => {
      await answerLookup(page, { status: 200, json: { email: "lina@buzzybeans.com", organizationName: "Buzzy Beans", roleName: roleName("role-cashier"), expiresAt: "2027-01-15T10:00:00Z" } });
      const check = async (scope?: string) => {
        await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
        const audit = await auditLayout(page, { minTarget: 44, ...(scope ? { scope } : {}) });
        if (!scope) expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
        expect(audit.leaking).toEqual([]);
        expect(audit.smallTargets).toEqual([]);
        expect(audit.smallInputs).toEqual([]);
        expect(audit.overflowingText).toEqual([]);
      };
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(`/${lang}/settings/invitations`);
        await expect(rows(page)).toHaveCount(team.invitations.length);
        await check();

        // The link step, with all its ways to send.
        await page.getByRole("button", { name: t.invite }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByLabel(t.inviteForm.emailLabel, { exact: true }).fill("new@shop.com");
        await choose(page, dialog.getByLabel(t.inviteForm.roleLabel, { exact: true }), roleName("role-cashier"));
        await dialog.getByRole("button", { name: t.inviteForm.create }).click();
        await expect(dialog.getByRole("button", { name: t.inviteForm.copy })).toBeVisible();
        await check('[role="dialog"]');
        await page.keyboard.press("Escape");

        await page.goto(`/${lang}/join?invite=token-123`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await check();
      }
    });
  });
}
