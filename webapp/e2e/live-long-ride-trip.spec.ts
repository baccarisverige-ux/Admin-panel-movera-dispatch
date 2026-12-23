import { expect, test } from "@playwright/test";
import { ADMIN, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer } from "./live-fake";

/** Job 21 (contract.json#longRide.admin.trip): the trip page shows the question, the answer, both prices, the reasons and whether the car left the route. */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const ASKED = { askId: "lra_1", state: "accepted", agreedPrice: SEK(30000), maxPrice: SEK(45000), askedAt: "2026-12-19T16:31:00Z", answeredAt: "2026-12-19T16:33:00Z", reasons: ["minutes", "km"], driverLeftRoute: true };

for (const [language, longRide, lines] of [
  ["en", ASKED, ["Long ride", "Why: More time, Longer way", "Agreed price: 300,00 kr", "Highest price: 450,00 kr", "Answer: Accepted", "Left the route: Yes", "17:31", "17:33"]],
  ["sv", ASKED, ["Lång resa", "Mer tid, Längre väg", "Avtalat pris: 300,00 kr", "Högsta pris: 450,00 kr", "Lämnade rutten: Ja"]],
  ["fr", ASKED, ["Course longue", "300,00 kr", "450,00 kr"]],
  ["en", { ...ASKED, state: "open", answeredAt: undefined, driverLeftRoute: false }, ["Answer: Waiting for an answer", "Left the route: No"]],
  ["en", { ...ASKED, state: "something_new" }, null],
  ["en", undefined, null],
] as const) {
  test(`${language}: the trip page and a long ride, ${longRide?.state ?? "never asked"}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "finance.read"], language }, trips: [{ ...structuredClone(COMPLETED_TRIP), tripId: "T2008", ...(longRide ? { longRide } : {}) }] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
    await fakeSettings(page);
    await page.goto("/");
    await page.locator('input[type="email"]').fill("owner@movera.se");
    await page.locator('input[type="password"]').fill("correct-horse");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await page.goto("/trips/T2008");
    await expect(page.getByTestId("trip-who-gets-what")).toBeVisible();
    const box = page.getByTestId("trip-long-ride");
    if (!lines) return expect(box).toHaveCount(0);
    for (const line of lines) await expect(box).toContainText(line);
    if (longRide?.state === "open") await expect(box.locator("time")).toHaveCount(1);
  });
}
