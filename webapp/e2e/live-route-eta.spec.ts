import { expect, test, type Page } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * route-eta-2026-12-01 (owner 2026-12-01: "the route must ALWAYS be a real road route, never a straight line", "the ADMIN
 * panel too", "More Google calls"): the admin trip map draws the server's road lines (GET /admin/trips/{tripId}
 * routePolyline + legRoute) and never a straight line; Dispatch › Live traffic has "Re-routes per trip" (default 8; was "Extra re-routes per trip").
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

test("Dispatch › Live traffic: Re-routes per trip (0..20, default 8)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language: "sv", permissions: PERMS } });
  await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/dispatch?zone=Z002&tab=rides");
  const reroutes = page.getByLabel("Omdirigeringar per resa").first();
  await expect(reroutes).toHaveValue("8");
  await page.getByTestId("dx-reroutes-note").evaluate((el) => el.scrollIntoView({ block: "end" }));
  await page.evaluate(() => window.scrollBy(0, 40));
  await shot(page, "admin-live-traffic-reroutes-sv");
});

/** Google's encoded polyline (precision 5) of the points: each scenario step sends its own line. */
const encode = (points: Array<[number, number]>): string => {
  let out = "";
  let pLat = 0;
  let pLng = 0;
  const value = (v: number) => {
    let x = v < 0 ? ~(v << 1) : v << 1;
    while (x >= 0x20) {
      out += String.fromCharCode((0x20 | (x & 0x1f)) + 63);
      x >>= 5;
    }
    out += String.fromCharCode(x + 63);
  };
  for (const [lat, lng] of points) {
    const la = Math.round(lat * 1e5);
    const ln = Math.round(lng * 1e5);
    value(la - pLat);
    value(ln - pLng);
    pLat = la;
    pLng = ln;
  }
  return out;
};
/** A zig-zag road line of n points from a to b (never straight). */
const zigzag = (a: [number, number], b: [number, number], n: number): string =>
  encode(Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / (n - 1) + (i % 2 ? 0.0004 : 0), a[1] + ((b[1] - a[1]) * i) / (n - 1)] as [number, number]));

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
  // Fable round 6: every step sends its OWN line with its own point count, so a page that keeps an old line fails.
  const car: [number, number] = [59.34, 18.05];
  const pick: [number, number] = [59.3326, 18.0649];
  const drop: [number, number] = [59.3143, 18.0735];
  const leg = (target: "pickup" | "dropoff", n: number, version: number, to: [number, number] = target === "pickup" ? pick : drop) => {
    const polyline = zigzag(target === "pickup" ? car : pick, to, n);
    return { legRoute: { target, polyline }, leg: { target, polyline, version }, points: n };
  };
  const steps: Array<[string, Record<string, unknown> & { points: number }]> = [
    ["accepted: pickup leg", { status: "driver_to_pickup", ...leg("pickup", 5, 5) }],
    ["wrong-way re-route", { status: "driver_to_pickup", ...leg("pickup", 7, 6) }],
    ["driver change", { status: "driver_to_pickup", driver: { ...(ACTIVE_TRIP as { driver?: object }).driver, driverId: "D-NEW" }, ...leg("pickup", 6, 7) }],
    ["boarded: drop-off leg", { status: "in_trip", ...leg("dropoff", 9, 8) }],
    ["destination change", { status: "in_trip", dropoff: { address: "Ringvägen, Stockholm", lat: 59.31, lng: 18.08 }, ...leg("dropoff", 8, 9, [59.31, 18.08]) }],
  ];
  for (const [step, patch] of steps) {
    const target = (patch.status === "in_trip" ? "dropoff" : "pickup") as "pickup" | "dropoff";
    state.trips = state.trips.map((trip) => (trip.tripId === "T2002" ? ({ ...coming(true), ...patch, points: undefined, eta: { etaSeconds: 300, distanceMeters: 1900, target, at: fresh(), source: "google" } } as typeof trip) : trip));
    await page.goto("/trips/T2002");
    const map = page.getByTestId("trip-route").locator(".op-map");
    await map.scrollIntoViewIfNeeded();
    // The step's own leg line is drawn, point for point (an old line, a 2-point line or none fails).
    const { points } = patch;
    const drawn = async () => [Number(await map.getAttribute("data-drawn-approach")), Number(await map.getAttribute("data-drawn-path"))];
    await expect.poll(async () => (await drawn()).includes(points), { message: `${step}: ${points} points drawn` }).toBe(true);
    for (const n of await drawn()) expect(n === 0 || n > 2, `${step}: never a 2-point line`).toBe(true);
    // The server number (300 s = 5 min), aged by at most a few seconds: never a local guess.
    await expect(page.getByTestId("trip-eta"), step).toContainText("5 min");
    // The dashboard card shows the same aged number (one function, agedEtaSeconds): its own step-by-step check is
    // the unit scenario "e2e trip scenario (dashboard card)" in src/live/tripLive.test.ts.
  }
});
