/*
 * Confirming an email and resetting a password both go through the link in an email, never a code.
 *
 * - Check your email (after sign-up): no code boxes, and "Send a new link".
 * - Forgot password: the email, then "we sent you a link", which can be sent again.
 * - Choose a new password (/reset-password#access_token=…&type=recovery, where Supabase sends the
 *   reset email's link): sets it; a link that is missing, expired or used asks for a new one; a
 *   reset session that lands on another page is passed on there and signs nobody in.
 * The backend calls are answered here, as the sample build has no backend.
 */
import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import { fill } from "../../lib/format";

const dictionaries = { en, ar } as const;
const STRONG = "Fresh-Pass-2026!";
// What Supabase puts after the "#" when the reset email's link works.
const RECOVERY = "#access_token=recovery-abc&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery";

for (const lang of ["en", "ar"] as const) {
  const { auth } = dictionaries[lang];

  test.describe(`${lang}: email links`, () => {
    test("Check your email has no code to type, and sends a new link", async ({ page }) => {
      let resent: unknown = null;
      await page.route("**/api/auth/resend-verification", async (route) => {
        resent = route.request().postDataJSON();
        await route.fulfill({ json: { message: "ok" } });
      });
      await page.goto(`/${lang}/verify-email`);
      // What the sign-up page leaves for this one (lib/session.ts, rememberPendingEmail).
      await page.evaluate(() => sessionStorage.setItem("daftr.pendingEmail", "owner@example.com"));
      await expect(page.getByText(auth.verifyEmail.subheading)).toBeVisible();
      await expect(page.locator("input")).toHaveCount(0);
      await page.getByRole("button", { name: auth.verifyEmail.resendButton }).click();
      await expect(page.getByRole("status").filter({ hasText: auth.verifyEmail.resent })).toBeVisible();
      expect(resent).toEqual({ email: "owner@example.com" });
    });

    test("Forgot password sends a link, and can send it again", async ({ page }) => {
      const asked: unknown[] = [];
      await page.route("**/api/auth/forgot-password", async (route) => {
        asked.push(route.request().postDataJSON());
        await route.fulfill({ json: { message: "ok" } });
      });
      await page.goto(`/${lang}/forgot-password`);
      await page.getByLabel(auth.fields.emailLabel).fill("Owner@Example.com");
      await page.getByRole("button", { name: auth.resetPassword.submit }).click();
      await expect(page.getByRole("status")).toHaveText(fill(auth.resetPassword.linkSent, { email: "owner@example.com" }));
      await page.getByRole("button", { name: auth.resetPassword.sendAgain }).click();
      await expect.poll(() => asked.length).toBe(2);
      expect(asked).toEqual([{ email: "owner@example.com" }, { email: "owner@example.com" }]);
    });

    test("the reset link chooses a new password", async ({ page }) => {
      let sent: unknown = null;
      await page.route("**/api/auth/reset-password", async (route) => {
        sent = route.request().postDataJSON();
        await route.fulfill({ json: { message: "Password updated successfully" } });
      });
      await page.goto(`/${lang}/reset-password${RECOVERY}`);
      const field = page.getByLabel(auth.resetPassword.newPasswordLabel, { exact: true });
      await field.fill("weak");
      await page.getByRole("button", { name: auth.resetPassword.submitNewPassword }).click();
      await expect(page.getByText(auth.errors.passwordWeak)).toBeVisible();
      await expect(field).toBeFocused();

      await field.fill(STRONG);
      await page.getByRole("button", { name: auth.resetPassword.submitNewPassword }).click();
      await expect(page.getByRole("status")).toHaveText(auth.resetPassword.done);
      expect(sent).toEqual({ access_token: "recovery-abc", newPassword: STRONG });
      // The used session is gone from the address bar.
      await expect(page).toHaveURL(`/${lang}/reset-password`);
      await page.getByRole("link", { name: auth.resetPassword.backToLogin }).click();
      await expect(page).toHaveURL(`/${lang}/login`);
    });

    test("an expired or used reset link asks for a new one", async ({ page }) => {
      await page.route("**/api/auth/reset-password", (route) =>
        route.fulfill({ status: 400, json: { message: "Invalid or expired recovery link", code: "reset_invalid" } })
      );
      await page.goto(`/${lang}/reset-password${RECOVERY}`);
      await page.getByLabel(auth.resetPassword.newPasswordLabel, { exact: true }).fill(STRONG);
      await page.getByRole("button", { name: auth.resetPassword.submitNewPassword }).click();
      await expect(page.getByRole("alert").filter({ hasText: auth.resetPassword.linkInvalid })).toBeVisible();
      await page.getByRole("link", { name: auth.resetPassword.newLink }).click();
      await expect(page).toHaveURL(`/${lang}/forgot-password`);
    });

    test("a reset link Supabase refused asks for a new one, with no second message", async ({ page }) => {
      await page.goto(`/${lang}/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
      await expect(page.getByRole("alert").filter({ hasText: auth.resetPassword.linkInvalid })).toBeVisible();
      await expect(page.getByTestId("email-link-error")).toHaveCount(0);
      await expect(page.locator("input")).toHaveCount(0);
      // The old "#…" doesn't follow them: no message about it on the next page.
      await page.getByRole("link", { name: auth.resetPassword.newLink }).click();
      await expect(page).toHaveURL(`/${lang}/forgot-password`);
      await expect(page.getByLabel(auth.fields.emailLabel)).toBeVisible();
      await expect(page.getByTestId("email-link-error")).toHaveCount(0);
    });

    test("a reset session sent to another page goes on to Choose a new password, signing nobody in", async ({ page }) => {
      await page.goto(`/${lang}/login${RECOVERY}`);
      await expect(page).toHaveURL(`/${lang}/reset-password${RECOVERY}`);
      await expect(page.getByLabel(auth.resetPassword.newPasswordLabel, { exact: true })).toBeVisible();
      expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("recovery-abc");
    });

    test("a reset page without a link says so", async ({ page }) => {
      await page.goto(`/${lang}/reset-password`);
      await expect(page.getByRole("alert").filter({ hasText: auth.resetPassword.linkInvalid })).toBeVisible();
      await expect(page.locator("input")).toHaveCount(0);
    });
  });
}
