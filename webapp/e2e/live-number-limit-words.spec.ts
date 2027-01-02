import { expect, test } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** A number box says its lowest and highest number in the admin's language, with the words the panel has already. */
for (const [language, landing, low, high] of [
  ["sv", "Kontrollpanel", "minst 1 ×", "högst 3 ×"],
  ["fr", "Tableau de bord", "au moins 1 ×", "au plus 3 ×"],
  ["en", "Dashboard", "at least 1 ×", "at most 3 ×"],
] as const) test(`${language}: a number under and over the limits of a box is refused in this language`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"], language } });
  await fakeSettings(page);
  await signIn(page, landing);
  await page.goto("/dispatch?zone=Z002");
  const box = page.locator('input[min="1"][max="3"][step="0.1"]');
  const said = page.locator("small.num-field-error");
  await box.fill("0,5");
  await expect(said).toHaveText(low);
  await box.fill("4");
  await expect(said).toHaveText(high);
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await said.scrollIntoViewIfNeeded();
  if (process.env.LIMIT_SHOTS) await page.screenshot({ path: `${process.env.LIMIT_SHOTS}/${language}.png` });
  await box.fill("2");
  await expect(said).toHaveCount(0);
});
