import { expect, test } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, DRIVER, fakeTripServer, signIn } from "./live-fake";

/**
 * Order M2 (row L-ADMIN-200-DRIVERS), proof only: Reservations › "Give to a driver" reads
 * "/admin/drivers?accountStatus=active&limit=200" (src/live/LiveReservations.tsx:48) and never follows nextCursor.
 * With 201 active drivers in the ride's zone, driver 201 is not offered.
 * This test is red on purpose and stays red until the repair (order M2b) follows the cursor.
 */
const RIGHTS = { permissions: [...ADMIN.permissions, "trips.intervene"] };
const DRIVERS = Array.from({ length: 201 }, (_, i) => ({ ...DRIVER, driverId: `D${5001 + i}`, firstName: "Driver", lastName: String(i + 1), accountStatus: "active", onlineStatus: "online", zoneIds: ["Z001"] }));
const BOOKED = { ...ACTIVE_TRIP, tripId: "T3001", kind: "scheduled", status: "requested", version: 5, driver: undefined, scheduledAt: "2099-01-01T08:00:00Z", reservation: { mode: "list", dispatchAt: "2099-01-01T07:40:00Z", freeChangeUntil: "2099-01-01T07:00:00Z", noDriver: true } };

test("M2: Give to a driver offers driver 201 of 201 (red today: the page reads only the first 200)", async ({ page }) => {
  await fakeTripServer(page, { admin: RIGHTS, trips: [BOOKED] as never, drivers: DRIVERS as never, pagedLists: true });
  await signIn(page);
  await page.goto("/reservations");
  const row = page.getByTestId("resv-T3001");
  await row.getByRole("button", { name: "Give to a driver" }).click();
  const choice = row.getByLabel("Driver", { exact: true });
  await expect(choice.locator("option", { hasText: "Driver 1" }).first()).toBeAttached();
  // The first 200 are there: the cut is exactly at the server's page of 200.
  await expect(choice.locator("option", { hasText: "Driver 200" })).toHaveCount(1);
  await expect(choice.locator("option", { hasText: "Driver 201" }), "driver 201 is not offered").toHaveCount(1, { timeout: 5000 });
});
