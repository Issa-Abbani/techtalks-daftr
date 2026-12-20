/*
 * Supabase's confirmation links land on the site with their result after the "#"
 * (components/auth/email-link-handler.tsx).
 */
import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };

const dictionaries = { en, ar, fr } as const;

for (const lang of ["en", "ar", "fr"] as const) {
  const t = dictionaries[lang].emailLink;

  test(`an expired link explains what happened and offers log in (${lang})`, async ({ page }) => {
    await page.goto(`/${lang}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=`);
    const alert = page.getByTestId("email-link-error");
    await expect(alert).toContainText(t.expiredTitle);
    await alert.getByRole("button", { name: t.close }).click();
    await expect(alert).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/${lang}$`));
  });
}

test("a link that worked signs the person in and opens the app", async ({ page }) => {
  await page.goto("/en#access_token=header.payload.signature&expires_in=3600&refresh_token=abc123&token_type=bearer&type=signup");
  await expect(page).toHaveURL(/\/en\/dashboard$/);
  const stored = await page.evaluate(() => Object.values(localStorage).join(""));
  expect(stored).toContain("header.payload.signature");
});

test("a password-reset link is left alone", async ({ page }) => {
  await page.goto("/en#access_token=x.y.z&refresh_token=abc&type=recovery");
  await expect(page).toHaveURL(/\/en#access_token/);
});

test("no message without a link result", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByTestId("email-link-error")).toHaveCount(0);
});
