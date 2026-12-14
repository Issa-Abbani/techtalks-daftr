/*
 * Loading states: the loading bar across the top while the next page loads, and the Join page's
 * skeleton while it checks an invitation.
 *
 * (The lists' skeletons, on Products, Sales, Stock changes, Categories, Team and Invitations,
 * show only when data takes over 200ms to arrive. The sample data answers at once, so they
 * appear once the backend is connected and a request is slow.)
 */

import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };

test.use({ viewport: { width: 1280, height: 900 } });

test("the loading bar runs while the next page loads, and goes once it's there", async ({ page }) => {
  await page.goto("/en/dashboard");
  // Hold the next page's data back for a moment, like a slow connection.
  await page.route("**/*_rsc=*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue().catch(() => {});
  });
  const bar = page.getByTestId("page-loading-bar");
  await expect(bar).toHaveCount(0);
  await page.getByRole("navigation", { name: en.appNav.label }).getByRole("link", { name: en.appNav.sales }).click();
  await expect(bar).toHaveCount(1);
  await expect(page).toHaveURL("/en/sales");
  await expect(bar).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a link to a spot on the same page doesn't start the loading bar", async ({ page }) => {
  await page.goto("/en/dashboard");
  await page.getByRole("link", { name: en.dashboard.lowCount.link }).click();
  await expect(page).toHaveURL(/#running-low$/);
  await expect(page.getByTestId("page-loading-bar")).toHaveCount(0);
});

test("while the Join page checks an invitation, it shows the shape of the form", async ({ page }) => {
  let answer: () => void = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/invitations/lookup", async (route) => {
    await answered;
    await route.fulfill({ status: 404, json: { message: "Not found" } });
  });
  await page.goto("/en/join?invite=token-123");
  await expect(page.getByRole("status")).toContainText(en.join.checking);
  await expect(page.locator(".skeleton")).toHaveCount(5);

  answer();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.join.invalid.title);
  await expect(page.locator(".skeleton")).toHaveCount(0);
});
