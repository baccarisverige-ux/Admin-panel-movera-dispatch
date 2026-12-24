import { expect, test, type Page } from "@playwright/test";

/**
 * Owner 2026-12-23 (ANSWERS 19:25): the screen-reader name of every price box on the Pricing page is in the admin's
 * language, made of the words shown beside it (zone, car type, row), never English on a Swedish or French page.
 */

async function session(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("movera-admin-session", "nora");
    localStorage.setItem("movera-admin-activity", String(Date.now()));
  });
}

async function pickLanguage(page: Page, code: "fr" | "sv") {
  await page.getByTestId("profile-button").click();
  const menu = page.locator("#profile-menu");
  await expect(menu).toBeVisible();
  await menu.locator("select").selectOption(code);
  await menu.getByRole("button", { name: "Save language" }).click();
  await expect(menu).toBeHidden();
}

const NAMES = {
  sv: { base: "Norrmalm Komfort Grundavgift", english: "Norrmalm Comfort Base fare" },
  fr: { base: "Norrmalm Confort Prise en charge de base", english: "Norrmalm Comfort Base fare" },
} as const;

for (const language of ["sv", "fr"] as const) {
  test(`${language}: the price boxes are named in the page's language`, async ({ page }) => {
    await session(page);
    await page.goto("/pricing");
    await pickLanguage(page, language);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(page.getByLabel(NAMES[language].base, { exact: true })).toBeVisible();
    await expect(page.getByLabel(NAMES[language].english, { exact: true })).toHaveCount(0);
  });
}
