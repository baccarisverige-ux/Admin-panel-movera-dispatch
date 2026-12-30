import { expect, test } from "@playwright/test";
import { ADMIN, API, DRIVER, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Contract v0.18.346 (contract.json#driverSound; SOUND-VOICE-ACCESSIBILITY, owner 2026-12-30): Pricing › Tips & limits ›
 * Driver sounds, next to Chat. The start values in the admin's language, each setting with its i; a change is saved with
 * Save tips & limits into CountryRules.driverSound of the country Standard. DRIVER_SOUND_SHOTS=<dir> writes the pictures.
 */
const SHOTS = process.env.DRIVER_SOUND_SHOTS;
const WORDS = {
  en: { landing: "Dashboard", title: "Driver sounds", voice: "Trip voice (start value)", flash: "Screen flash for requests" },
  sv: { landing: "Kontrollpanel", title: "Förarljud", voice: "Resröst (startvärde)", flash: "Skärmblink vid förfrågningar" },
  fr: { landing: "Tableau de bord", title: "Sons du chauffeur", voice: "Voix de course (valeur de départ)", flash: "Clignotement de l’écran pour les demandes" },
} as const;
const SWITCHES = { "trip-voice": true, "trip-events": true, "device-issues": true, "navigation-voice": false, "navigation-lower": false, "always-play": true, vibrate: true, flash: false, torch: true } as const;

for (const language of ["en", "sv", "fr"] as const) {
  test(`driverSound, ${language}: the card shows the start values, in the admin's language, each with its i`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await fakeTripServer(page, { admin: { language, permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } });
    await fakeSettings(page);
    await signIn(page, WORDS[language].landing);
    await page.goto("/pricing?tab=extras&scope=standard-SE&zone=standard-SE");
    const card = page.getByTestId("driver-sound-settings");
    await expect(card).toContainText(WORDS[language].title);
    // One man voice, on/off only (owner 19:05 UTC 30 Dec): a switch, no list of voices.
    // The only select is the start offer sound: 11 names, the same in every language, start Movera (owner ~19:20 / 19:30 UTC).
    await expect(card.locator("select")).toHaveCount(1);
    await expect(card.getByTestId("driver-sound-offer-sound")).toHaveValue("movera");
    await expect(card.getByTestId("driver-sound-offer-sound").locator("option")).toHaveText(["Movera", "Sonar", "Echo", "Hop", "Twin", "Ladder", "Blip", "Signal", "Glide", "Knock", "Wave"]);
    await expect(card.getByTestId("driver-sound-trip-voice").locator("xpath=ancestor::label[1]")).toContainText(WORDS[language].voice);
    for (const [id, on] of Object.entries(SWITCHES)) {
      const box = card.getByTestId(`driver-sound-${id}`);
      if (on) await expect(box, id).toBeChecked();
      else await expect(box, id).not.toBeChecked();
      await expect(box.locator("xpath=ancestor::span[contains(@class,'setting-info-line')][1]").locator(".setting-info"), id).toHaveCount(1);
    }
    await expect(card.getByTestId("driver-sound-flash").locator("xpath=ancestor::label[1]")).toContainText(WORDS[language].flash);
    // The phone light is used only while screen flash is on.
    await expect(card.getByTestId("driver-sound-torch")).toBeDisabled();
    await expect(card.getByLabel(/^(Volume of Movera sounds|Volym för Moveras ljud|Volume des sons Movera)$/)).toHaveValue("70");
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/${language}-driver-sound.png` });
  });
}

test("driverSound: a changed trip voice, volume and flash are saved into the Standard's country_rules (settings.edit)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] } });
  const server = await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto("/pricing?tab=extras&scope=standard-SE&zone=standard-SE");
  const card = page.getByTestId("driver-sound-settings");
  await card.getByTestId("driver-sound-offer-sound").selectOption("knock");
  await card.getByTestId("driver-sound-trip-voice").locator("xpath=ancestor::label[1]").click();
  await expect(card.getByTestId("driver-sound-trip-voice")).not.toBeChecked();
  await card.getByLabel("Volume of Movera sounds", { exact: true }).fill("50");
  await card.getByTestId("driver-sound-flash").locator("xpath=ancestor::label[1]").click();
  await expect(card.getByTestId("driver-sound-flash")).toBeChecked();
  await expect(card.getByTestId("driver-sound-torch")).toBeEnabled();
  // Battery levels (owner Q5+): red above the second is marked; back in order it saves.
  const red = card.getByLabel("Red battery warning", { exact: true });
  await expect(red).toHaveValue("5");
  await red.fill("20");
  await expect(red.locator("xpath=ancestor::span[contains(@class,'num-field')][1]")).toHaveClass(/invalid/);
  await red.fill("8");
  await expect(red.locator("xpath=ancestor::span[contains(@class,'num-field')][1]")).not.toHaveClass(/invalid/);

  // The unsaved changes name each change in plain words.
  const changes = page.getByRole("list", { name: "Unsaved changes" });
  await expect(changes).toContainText("Trip voice (driver, start value): On → Off");
  await expect(changes).toContainText("Start offer sound (driver): Movera → Knock");
  await expect(changes).toContainText("Driver sound volume (start value): 70 % → 50 %");
  await expect(changes).toContainText("Screen flash for requests (driver, start value): Off → On");
  await expect(changes).toContainText("Red battery warning (driver, start value): 5 % → 8 %");
  server.sent.length = 0;
  await page.getByTestId("pricing-extras").locator('[data-command="admin.pricing.saveCountry"]').click();
  const dialog = page.getByRole("dialog", { name: /^Save tips/ });
  await dialog.getByRole("button", { name: /^Confirm$/ }).click();

  const sent = () => server.sent.filter((call) => call.method === "PUT" && call.path.includes("country_rules") && call.body?.["country"] === "SE").map((call) => call.body!["document"] as Record<string, unknown>);
  await expect.poll(() => sent().length).toBe(1);
  expect(sent()[0]!["driverSound"]).toEqual({ tripVoice: false, offerSoundStart: "knock", tripEvents: true, deviceIssues: true, batteryWarnFirst: 25, batteryWarnSecond: 15, batteryWarnCritical: 8, navigationVoice: false, navigationLower: false, alwaysPlayRequests: true, flash: true, torch: true, vibrate: true, volume: 0.5 });
});

for (const [saved, line] of [["sonar", "Offer sound: Sonar"], [null, "Offer sound: the country's start sound"]] as const) {
  test(`driver profile, Ride preferences: the driver's own offer sound read only (${saved ?? "none saved"})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await fakeTripServer(page, { drivers: [{ ...DRIVER }], admin: { language: "en", permissions: ["overview.read", "drivers.read", "trips.read"] } });
    await page.route(`${API}/**/admin/drivers/D1001/preferences*`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ driverId: "D1001", categoriesOff: [], updatedAt: null, offerSoundId: saved }) }));
    await signIn(page);
    await page.goto("/drivers/D1001");
    const box = page.getByTestId("driver-preferences");
    await box.getByRole("button", { name: "Show" }).click();
    await expect(box.getByTestId("driver-offer-sound")).toHaveText(line);
    // Read only: nothing on the box changes the sound.
    await expect(box.locator("select, input")).toHaveCount(0);
  });
}
