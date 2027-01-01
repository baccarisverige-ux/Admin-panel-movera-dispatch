import { expect, test } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer } from "./live-fake";

/** The help under "Offline driver loses the ride" (owner 2027-01-01, "A (Recommended)"), in the three languages of the page. */
const HELP = {
  en: "A driver who is offline at Leave now, or who goes offline after it before he starts the ride: after these minutes the ride goes to another driver and you get an alert. A driver who stays online keeps the ride. A driver whose account is blocked loses the ride at once.",
  sv: "En förare som är offline vid Åk nu, eller som går offline efter det innan föraren startar resan: efter de här minuterna går resan till en annan förare och du får en avisering. En förare som fortsätter vara online behåller resan. En förare vars konto är spärrat förlorar resan direkt.",
  fr: "Un chauffeur hors ligne à Partir maintenant, ou qui passe hors ligne après, avant de démarrer la course : après ces minutes, la course passe à un autre chauffeur et vous recevez une alerte. Un chauffeur qui reste en ligne garde la course. Un chauffeur dont le compte est bloqué perd la course tout de suite.",
} as const;
for (const language of ["en", "sv", "fr"] as const) test(`${language}: who loses a booked ride when he is offline, and when`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { language, role: "super", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } } as never);
  await fakeSettings(page);
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.goto("/dispatch?zone=Z002&tab=reservations");
  await expect(page.getByText(HELP[language], { exact: true })).toBeVisible();
});
