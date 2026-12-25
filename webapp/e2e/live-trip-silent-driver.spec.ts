import { expect, test, type Page } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * SAFETY (contract v0.18.303, silentOnRide.mark): the trip page says that the driver's phone sends no position, and for
 * how long, when the server put TripProjection.driverSilentAlert on the ride: before pickup and with the rider on board.
 */
async function open(page: Page, trip: Record<string, unknown>) {
  await fakeTripServer(page, { admin: { role: "super", permissions: [...ADMIN.permissions, "settings.read"] }, trips: [{ ...ACTIVE_TRIP, driverId: "D1001", ...trip }] as never });
  await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2002");
  await expect(page.getByRole("heading", { name: "Trip T2002" })).toBeVisible();
}
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000 - 5_000).toISOString();
const alert = (minutes: number) => ({ kind: "driver_silent", silentSince: ago(minutes), lastFixAt: ago(minutes), at: ago(minutes - 3) });

for (const [name, status, minutes] of [["before pickup", "driver_to_pickup", 4], ["with the rider on board", "in_trip", 31]] as const) {
  test(`${name}: the minutes without a position`, async ({ page }) => {
    await open(page, { status, driverSilentAlert: alert(minutes) });
    await expect(page.getByTestId("trip-driver-silent")).toHaveText(`No position for ${minutes} min`);
  });
}

for (const [name, trip] of [["no mark on the ride", { status: "driver_to_pickup" }], ["a ride that has ended", { status: "failed", driverSilentAlert: alert(200) }]] as const) {
  test(`${name}: nothing is said`, async ({ page }) => {
    await open(page, trip);
    await expect(page.getByTestId("trip-driver-silent")).toHaveCount(0);
  });
}
