import { expect, test, type Page } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * route-eta-2026-12-01 (owner 2026-12-01: "the route must ALWAYS be a real road route, never a straight line", "the ADMIN
 * panel too", "More Google calls"): the admin trip map draws the server's road lines (GET /admin/trips/{tripId}
 * routePolyline + legRoute) and never a straight line; Dispatch › Live traffic has "Extra re-routes per trip" (default 8).
 * Screenshots go to SHOTS when it is set (1440x900).
 */
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false }); };
const PERMS = [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"];
const ROAD = "wkciJshgmBvGcGzJsDjMgT~MgTbQkCnKvL~H~CnKwBfJcG";
const LEG = "_zdiJokdmBfE_XfJ{TvL{T~MkW";
const coming = (lines: boolean) => ({
  ...ACTIVE_TRIP,
  status: "driver_to_pickup",
  dropoff: { address: "Medborgarplatsen, Stockholm", lat: 59.3143, lng: 18.0735 },
  driverLocation: { lat: 59.34, lng: 18.05, measuredAt: "2026-10-26T09:20:00Z" },
  eta: { etaSeconds: 300, distanceMeters: 1900, target: "pickup", at: "2026-10-26T09:20:00Z", source: "google" },
  ...(lines ? { routePolyline: ROAD, legRoute: { target: "pickup", polyline: LEG } } : {}),
});

for (const lines of [true, false]) {
  test(`trip map: ${lines ? "the server road lines are drawn" : "no road line yet: no straight line"}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const state = await fakeTripServer(page, { admin: { language: "sv", permissions: PERMS } });
    state.trips = state.trips.map((trip) => (trip.tripId === "T2002" ? (coming(lines) as typeof trip) : trip));
    await fakeSettings(page);
    await signIn(page, "Kontrollpanel");
    await page.goto("/trips/T2002");
    const route = page.getByTestId("trip-route");
    await route.scrollIntoViewIfNeeded();
    await expect(route).toBeVisible();
    // Review round 2: the lines themselves (the fake list rows carry no road lines, like the real server).
    const map = route.locator(".op-map");
    if (lines) {
      await expect(map).toHaveAttribute("data-path-points", "10");
      await expect(map).toHaveAttribute("data-approach-points", "5");
      // Review round 3: what the map LAYER holds (the GeoJSON source data), not only the props.
      await expect(map).toHaveAttribute("data-drawn-path", "10");
      await expect(map).toHaveAttribute("data-drawn-approach", "5");
    } else {
      await expect(map).toHaveAttribute("data-path-points", "0");
      await expect(map).toHaveAttribute("data-approach-points", "0");
      await expect(map).toHaveAttribute("data-drawn-path", "0");
      await expect(map).toHaveAttribute("data-drawn-approach", "0");
    }
    // Review round 3: the server ETA is shown (5 min = 300 s, aged by at most a few seconds since the fake tick).
    await expect(page.getByTestId("trip-eta")).toContainText("min");
    await page.waitForTimeout(1500);
    await shot(page, `admin-trip-map-${lines ? "road" : "no-straight-line"}-sv`);
  });
}

test("Dispatch › Live traffic: Extra re-routes per trip (0..20, default 8)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language: "sv", permissions: PERMS } });
  await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/dispatch?zone=Z002&tab=rides");
  const reroutes = page.getByLabel("Extra omdirigeringar per resa").first();
  await expect(reroutes).toHaveValue("8");
  await page.getByTestId("dx-reroutes-note").evaluate((el) => el.scrollIntoView({ block: "end" }));
  await page.evaluate(() => window.scrollBy(0, 40));
  await shot(page, "admin-live-traffic-reroutes-sv");
});

/**
 * Fable round 5 (coordinator: an END-TO-END trip scenario before every hand-off): the same sequence as the server
 * e2e on the trip page and the dashboard. After every step the trip map draws more than 2 road points (never 2,
 * never empty) and the ETA shown is the server's number.
 */
test("e2e trip scenario: road lines and the server ETA after every step", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { language: "sv", permissions: PERMS } });
  await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  const fresh = () => new Date().toISOString();
  const steps: Array<[string, Record<string, unknown>]> = [
    ["accepted: pickup leg", { status: "driver_to_pickup", legRoute: { target: "pickup", polyline: LEG }, leg: { target: "pickup", polyline: LEG, version: 5 } }],
    ["wrong-way re-route", { status: "driver_to_pickup", legRoute: { target: "pickup", polyline: LEG }, leg: { target: "pickup", polyline: LEG, version: 6 } }],
    ["driver change", { status: "driver_to_pickup", driver: { ...(ACTIVE_TRIP as { driver?: object }).driver, driverId: "D-NEW" }, legRoute: { target: "pickup", polyline: LEG }, leg: { target: "pickup", polyline: LEG, version: 7 } }],
    ["boarded: drop-off leg", { status: "in_trip", legRoute: { target: "dropoff", polyline: ROAD }, leg: { target: "dropoff", polyline: ROAD, version: 8 } }],
    ["destination change", { status: "in_trip", dropoff: { address: "Ringvägen, Stockholm", lat: 59.31, lng: 18.08 }, legRoute: { target: "dropoff", polyline: ROAD }, leg: { target: "dropoff", polyline: ROAD, version: 9 } }],
  ];
  for (const [step, patch] of steps) {
    const target = (patch.status === "in_trip" ? "dropoff" : "pickup") as "pickup" | "dropoff";
    state.trips = state.trips.map((trip) => (trip.tripId === "T2002" ? ({ ...coming(true), ...patch, eta: { etaSeconds: 300, distanceMeters: 1900, target, at: fresh(), source: "google" } } as typeof trip) : trip));
    await page.goto("/trips/T2002");
    const map = page.getByTestId("trip-route").locator(".op-map");
    await map.scrollIntoViewIfNeeded();
    for (const attr of ["data-path-points", "data-drawn-path"]) {
      const n = Number(await map.getAttribute(attr));
      expect(n, `${step}: ${attr}`).toBeGreaterThan(2);
    }
    // The server number (300 s = 5 min), aged by at most a few seconds: never a local guess.
    await expect(page.getByTestId("trip-eta"), step).toContainText("5 min");
    // The dashboard card shows the same aged number (one function, agedEtaSeconds): its own step-by-step check is
    // the unit scenario "e2e trip scenario (dashboard card)" in src/live/tripLive.test.ts.
  }
});
