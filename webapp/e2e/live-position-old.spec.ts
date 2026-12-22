import { expect, test, type Page } from "@playwright/test";
import { ADMIN, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Contract 0.18.251 (TripFinish.positionOld, admin view): the trip page's Who gets what box says in one line why the
 * booked price stayed (the car's last position was too old at the end); without the field there is no line.
 * Picture (en) where SHOTS points (default test-results/position-old).
 */
const SHOTS = process.env["SHOTS"] ?? "test-results/position-old";
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "trips.intervene", "payments.refund", "finance.read"];
const trip = (finish: Record<string, unknown> | undefined) => ({ ...COMPLETED_TRIP, tripId: "T2010", paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(25440), movera: SEK(6360), debtCollected: SEK(0), refunded: SEK(0) }, ...(finish ? { finish } : {}) });

async function open(page: Page, finish: Record<string, unknown> | undefined) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [trip(finish)] as never, riders: [{ ...RIDERS[0] }] });
  await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2010");
  await expect(page.getByTestId("trip-who-gets-what")).toBeVisible();
}

test("positionOld there: one line with the age and the distance", async ({ page }) => {
  await open(page, { endedEarly: false, positionOld: { ageSeconds: 380, distanceMeters: 2450 } });
  await expect(page.getByTestId("trip-position-old")).toHaveText("The price stayed as booked: the car's last position was 6 min old, 2.4 km from the drop-off.");
  await page.getByTestId("trip-who-gets-what").screenshot({ path: `${SHOTS}/en-position-old.png` });
});

test("positionOld absent: no line", async ({ page }) => {
  await open(page, { endedEarly: false });
  await expect(page.getByTestId("trip-position-old")).toHaveCount(0);
});
