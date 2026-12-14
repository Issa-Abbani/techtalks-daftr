/*
 * The AI assistant page (/[lang]/assistant), with the sample build's scripted answers
 * (lib/assistant-api.ts): no model is called. Covers the dashboard link, example questions,
 * a proposal card with Confirm and Cancel, and phones. Every language.
 */
import { expect, test } from "@playwright/test";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };
import { auditLayout } from "./helpers";

const dictionaries = { en, ar, fr } as const;
const SELL = { en: "Sell 2 bottles of water", ar: "بع زجاجتَي ماء", fr: "Vends 2 bouteilles d'eau" } as const;

for (const lang of ["en", "ar", "fr"] as const) {
  const a = dictionaries[lang].assistant;

  test.describe(`assistant (${lang})`, () => {
    test("the dashboard links to it", async ({ page }) => {
      await page.goto(`/${lang}/dashboard`);
      await page.getByRole("link", { name: a.openLink }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/assistant$`));
      await expect(page.getByRole("heading", { level: 1, name: a.heading })).toBeVisible();
    });

    test("an example question gets an answer", async ({ page }) => {
      await page.goto(`/${lang}/assistant`);
      await page.getByRole("button", { name: a.examples[0] }).click();
      const conversation = page.getByTestId("conversation");
      await expect(conversation).toContainText(a.examples[0]!);
      await expect(conversation).toContainText(a.sample);
      // The examples go once the conversation starts.
      await expect(page.getByRole("button", { name: a.examples[1] })).toHaveCount(0);
    });

    test("a sale is proposed, saved only on Confirm; another is cancelled", async ({ page }) => {
      await page.goto(`/${lang}/assistant`);
      const input = page.getByRole("textbox", { name: a.inputLabel });
      await input.fill(SELL[lang]);
      await input.press("Enter");
      const card = page.getByTestId("proposal").last();
      await expect(card.getByRole("heading", { name: a.proposalSale })).toBeVisible();
      await expect(card).toContainText("Water 500 ml");
      await card.getByRole("button", { name: a.confirm }).click();
      await expect(card.getByRole("status")).toHaveText(a.confirmed);
      await expect(card.getByRole("button", { name: a.confirm })).toHaveCount(0);

      await input.fill(SELL[lang]);
      await page.getByRole("button", { name: a.send }).click();
      const second = page.getByTestId("proposal").nth(1);
      await second.getByRole("button", { name: a.cancel }).click();
      await expect(second.getByRole("status")).toHaveText(a.cancelled);
    });

    test("Send is off until something is typed", async ({ page }) => {
      await page.goto(`/${lang}/assistant`);
      await expect(page.getByRole("button", { name: a.send })).toBeDisabled();
      await page.getByRole("textbox", { name: a.inputLabel }).fill("   ");
      await expect(page.getByRole("button", { name: a.send })).toBeDisabled();
    });

    test("fits a phone", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`/${lang}/assistant`);
      const input = page.getByRole("textbox", { name: a.inputLabel });
      await input.fill(SELL[lang]);
      await input.press("Enter");
      await expect(page.getByTestId("proposal")).toBeVisible();
      const audit = await auditLayout(page, { minTarget: 44, scope: "main" });
      expect(audit.pageOverflow.scrollWidth).toBeLessThanOrEqual(audit.pageOverflow.clientWidth);
      expect(audit.overflowingText).toEqual([]);
      expect(audit.smallTargets).toEqual([]);
    });
  });
}

for (const lang of ["en", "ar", "fr"] as const) {
  const s = dictionaries[lang].adminAssistant;
  test(`God dashboard: the assistant can be turned off and on for a business (${lang})`, async ({ page }) => {
    await page.goto(`/${lang}/admin`);
    await page.getByRole("button", { name: /Buzzy Beans/ }).click();
    await expect(page.getByTestId("assistant-state")).toHaveText(s.on);
    await page.getByRole("button", { name: s.turnOff }).click();
    await expect(page.getByTestId("assistant-state")).toHaveText(s.off);
    await page.getByRole("button", { name: s.turnOn }).click();
    await expect(page.getByTestId("assistant-state")).toHaveText(s.on);
  });
}
