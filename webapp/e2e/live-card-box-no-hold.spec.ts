import { expect, test } from "@playwright/test";
import { ADMIN, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer } from "./live-fake";

/**
 * L-ADMIN-CARD-BOX (server e7615bda): a card ride where nothing was held sends cardPayment.state no_hold or never_charged.
 * Before, the admin could not read either and drew no card box on the trip page. CARD_BOX_SHOTS=1 writes the pictures.
 */
const RIGHTS = { permissions: [...ADMIN.permissions, "trips.intervene", "payments.refund", "finance.read"] };
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const card = (state: string) => ({ state, hold: null, captured: null, availableOn: null, refundQueued: SEK(0), refundSent: SEK(0), refundRefused: SEK(0), debt: null, openDisputes: 0 });
const WORDS = {
  en: ["No hold on the card", "The card was never charged"],
  sv: ["Inget reserverat på kortet", "Kortet debiterades aldrig"],
  fr: ["Aucun montant bloqué sur la carte", "La carte n'a jamais été débitée"],
} as const;

for (const language of ["en", "sv", "fr"] as const) {
  for (const [index, state] of (["no_hold", "never_charged"] as const).entries()) {
    test(`trip page: card state ${state} has its box (${language})`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await fakeTripServer(page, { admin: { ...RIGHTS, language } as never, trips: [{ ...structuredClone(COMPLETED_TRIP), tripId: "T2009", paymentMethod: "card", paymentStatus: null, cardPayment: card(state) }] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
      await fakeSettings(page);
      await page.goto("/");
      await page.locator('input[type="email"]').fill("owner@movera.se");
      await page.locator('input[type="password"]').fill("correct-horse");
      await page.locator('button[type="submit"]').click();
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await page.goto("/trips/T2009");
      const box = page.getByTestId("trip-card-payment");
      await expect(box).toContainText(WORDS[language][index]!);
      if (process.env["CARD_BOX_SHOTS"] === "1") await box.screenshot({ path: `e2e/card-box/screenshots/${state}-${language}.png` });
    });
  }
}
