import { expect, test } from "@playwright/test";
import { ACTIVE_TRIP, fakeTripServer, signIn } from "./live-fake";

// Dashboard › Work and Reservations show the same booked rides, and a ride's link opens the server's ride.
test("a booked ride without a driver is on Dashboard > Work with its red warning, and opens its trip page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const at = new Date(Date.now() + 40 * 60_000).toISOString();
  const ride = { ...ACTIVE_TRIP, tripId: "T3001", kind: "scheduled", status: "requested", driverId: null, driver: null, acceptedAt: undefined, version: 5, scheduledAt: at, reservation: { mode: "list", dispatchAt: at, freeChangeUntil: at, noDriver: true } };
  await fakeTripServer(page, { trips: [ride] as never });
  await signIn(page);
  await page.goto("/?tab=work");
  const card = page.locator(".rides-card");
  await expect(card.locator(".ride-counters")).toContainText("1 Upcoming");
  await expect(card.locator(".ride-counters")).toContainText("1 Unassigned");
  await expect(card.locator("tr.ride-red")).toHaveCount(1);
  await card.locator("tr.ride-red").getByRole("link").click();
  await expect(page).toHaveURL(/\/trips\/T3001/);
  await expect(page.locator("#content")).toContainText("T3001");
  await page.goto("/reservations");
  await expect(page.getByTestId("resv-T3001")).toBeVisible();
});
