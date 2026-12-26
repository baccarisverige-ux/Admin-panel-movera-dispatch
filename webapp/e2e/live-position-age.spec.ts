import { expect, test } from "@playwright/test";
import { ADMIN, SOS_INCIDENT, fakeTripServer, signIn, type Incident } from "./live-fake";

/** An SOS case with an old phone position and a fresh car position: two ages, and only the old one is marked. POSITION_AGE_SHOTS=<dir> saves the pictures. */
const SAFETY = { permissions: [...ADMIN.permissions, "incidents.read", "safety.edit"] };
const SHOTS = process.env["POSITION_AGE_SHOTS"];

for (const [language, home, phone, car] of [
  ["en", "Dashboard", "Phone position 20 min ago, older than 120 s: call to check;", /^car position \d+ s ago$/],
  ["sv", "Kontrollpanel", "Telefonens position för 20 min sedan, äldre än 120 s: ring och kontrollera;", /^bilens position för \d+ s sedan$/],
  ["fr", "Tableau de bord", "Position du téléphone il y a 20 min, plus de 120 s : appelez pour vérifier;", /^position de la voiture il y a \d+ s$/],
] as const) {
  test(`${language}: the phone and the car position each have their own age`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
    const sos = { ...SOS_INCIDENT, openedAt: ago(1200), position: { ...SOS_INCIDENT.position, at: ago(1200) }, driverPosition: { ...SOS_INCIDENT.driverPosition, measuredAt: ago(5) } };
    await fakeTripServer(page, { admin: { ...SAFETY, language }, incidents: [sos] as Incident[] });
    await signIn(page, home);
    await page.goto("/incidents?case=inc_1");
    const note = page.locator(".op-case-split .op-help").filter({ has: page.locator("svg") }).first();
    await expect(note).toBeVisible();
    if (SHOTS) await page.locator(".op-case-split > *").first().screenshot({ path: `${SHOTS}/sos-${language}.png` });
    await expect(page.getByTestId("position-age-phone")).toHaveText(phone);
    await expect(page.getByTestId("position-age-phone")).toHaveClass("op-late");
    await expect(page.getByTestId("position-age-car")).toHaveText(car);
    await expect(page.getByTestId("position-age-car")).not.toHaveClass("op-late");
  });
}
