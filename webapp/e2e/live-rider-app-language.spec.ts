import { expect, test, type Page } from "@playwright/test";
import { ADMIN, RIDERS, fakeTripServer, signIn } from "./live-fake";

/**
 * contract.json#noticeLanguage.appLanguage: Riders › rider page shows, under "Language", the language the rider's app
 * shows, else the account's language. A server from before the field: the row as it was.
 */
async function languageRow(page: Page, fields: Record<string, unknown>, admin: "en" | "sv" | "fr" = "en") {
  await fakeTripServer(page, { admin: { permissions: ADMIN.permissions, language: admin } as never, riders: [{ ...RIDERS[0], ...fields }] as never });
  await signIn(page, { en: "Dashboard", sv: "Kontrollpanel", fr: "Tableau de bord" }[admin]);
  await page.goto(`/riders/${RIDERS[0].riderId}`);
  return page.locator(".rd-dl > div").filter({ has: page.locator("dt", { hasText: /^\s*(Language|Språk|Langue)$/ }) }).locator("dd");
}

test("the language the app shows comes before the account's language", async ({ page }) => {
  await expect(await languageRow(page, { appLanguage: "sv", language: "en" })).toHaveText("Swedish");
});

test("no app has reported a language: the account's language", async ({ page }) => {
  await expect(await languageRow(page, { appLanguage: null, language: "fr" })).toHaveText("French");
});

test("an older server without the field: the row as it was", async ({ page }) => {
  await expect(await languageRow(page, { language: "fr" })).toHaveText("Not connected yet");
});

test("neither language: the row as it was", async ({ page }) => {
  await expect(await languageRow(page, { appLanguage: null })).toHaveText("Not connected yet");
});

for (const [admin, word] of [["sv", "Svenska"], ["fr", "Suédois"]] as const) {
  test(`the language's name in the panel's own language (${admin})`, async ({ page }) => {
    await expect(await languageRow(page, { appLanguage: "sv" }, admin)).toHaveText(word);
  });
}
