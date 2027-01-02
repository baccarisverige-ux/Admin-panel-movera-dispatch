import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, COMPLETED_TRIP, DRIVER, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * A typed amount is for one ride, and for one press (TEN OF TEN order 34): another ride starts with its own empty box, and
 * a money button is never on between the answer and the emptied box. What counts is the body of the send.
 */
const NOW = new Date("2026-12-15T10:00:00Z");
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...new Set([...ADMIN.permissions, "settings.read", "trips.intervene", "finance.read", "finance.edit", "drivers.edit", "riders.edit", "dispatch.read", "dispatch.edit", "dispatch.control", "approval.decide"])];
const SEARCHING = { ...ACTIVE_TRIP, status: "searching", version: 2, driverId: undefined, driver: undefined, acceptedAt: undefined };
const RIDE_A = { ...SEARCHING, tripId: "T2003", riderId: "R501", createdAt: "2026-12-15T09:55:00Z" };
const RIDE_B = { ...SEARCHING, tripId: "T2004", riderId: "R502", createdAt: "2026-12-15T09:57:00Z" };
const BOOKED = { ...ACTIVE_TRIP, kind: "scheduled", status: "requested", version: 5, driver: undefined, driverId: undefined, scheduledAt: "2099-01-01T08:00:00Z", reservation: { mode: "list", dispatchAt: "2099-01-01T07:40:00Z", freeChangeUntil: "2099-01-01T07:00:00Z" } };
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash" };
const FREE = { driverId: "D1002", firstName: "Bo", lastName: "Ek", onlineStatus: "online", zoneId: "Z001", zoneIds: ["Z001"], categoryIds: ["standard"], location: { lat: 59.333, lng: 18.064, measuredAt: NOW.toISOString() }, tripId: null };
const near = (driverId: string, firstName: string) => ({ driverId, firstName, onlineStatus: "online", location: { lat: 59.333, lng: 18.064, measuredAt: NOW.toISOString() }, distanceMeters: 900, pickupEtaSeconds: 180, zoneId: "Z001", categoryIds: ["standard"] });

type Body = Record<string, any>;
async function start(page: Page, at: string) {
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const rides = [RIDE_A, RIDE_B, FINISHED, { ...BOOKED, tripId: "T3001" }, { ...BOOKED, tripId: "T3002", scheduledAt: "2099-01-02T08:00:00Z" }];
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: PERMS }, trips: structuredClone(rides), riders: structuredClone(RIDERS), drivers: [{ ...DRIVER, accountStatus: "active", onlineStatus: "online" }] } as never);
  await fakeSettings(page);
  const sent: { path: string; body: Body }[] = [];
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const ride = rides.find((one) => path.startsWith(`/admin/trips/${one.tripId}`));
    if (request.method() === "GET") {
      if (path.endsWith("/live/drivers")) return json(route, 200, { items: [FREE], updatedAt: NOW.toISOString() });
      if (path.endsWith("/nearby-drivers")) return json(route, 200, { scope: "zone", items: [near("D1001", "Anna"), near("D1002", "Bo")] });
      if (/\/T200[34]\/offers$/.test(path)) return json(route, 200, { items: [], nextCursor: null });
      if (ride && ride !== FINISHED && path.endsWith(ride.tripId)) return json(route, 200, ride);
      return route.fallback();
    }
    if (!/\/(assign|radar-group|driver-bonus|wallet-credit|driver-pay|dispatch-now)$/.test(path)) return route.fallback();
    sent.push({ path, body: (request.postDataJSON() ?? {}) as Body });
    if (path.endsWith("/wallet-credit")) return json(route, 200, { ...RIDERS[0], version: 9 });
    if (path.endsWith("/radar-group")) return json(route, 200, { groupId: "rg_1", tripId: ride!.tripId, offers: [{ groupId: "rg_1" }], expiresAt: "2026-12-15T10:00:20Z", projection: ride });
    return json(route, 200, ride ?? {});
  });
  await signIn(page, "Dashboard");
  await page.goto(at);
  return sent;
}
/** Confirms the step that asks once more, with a reason. */
async function confirm(page: Page) {
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel("Reason", { exact: true });
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
}

// --- (C) one box per ride ---
const popup = (page: Page) => page.getByTestId("rider-popup");
const box = (at: Page | Locator) => at.getByLabel("Money for the driver");
/** Opens a ride from the list of waiting riders, as the admin does, while another ride may still be open. */
async function openRide(page: Page, tripId: string) {
  const dashboard = page.getByRole("list", { name: "Riders looking for a driver" }).locator("li").nth(tripId === "T2003" ? 0 : 1).getByRole("button", { name: /on the map$/ });
  await dashboard.or(page.locator(`#dx-req-${tripId}`).getByRole("button", { name: "See on map" })).click();
  await expect(popup(page).locator(".map-popup-code")).toHaveText(tripId);
  await expect(box(popup(page))).toBeVisible();
}
const MAPS = [{ name: "Dashboard", at: "/?country=SE&tab=live&ride=T2003" }, { name: "Dispatch", at: "/dispatch?country=SE&view=live" }];
for (const map of MAPS) {
  const add = (page: Page) => popup(page).locator('[data-command="admin.trip.driverBonus"]');

  test(`${map.name} map: an amount typed for one ride is not in the next ride's box`, async ({ page }) => {
    const sent = await start(page, map.at);
    await openRide(page, "T2003");
    await box(popup(page)).fill("50");
    await openRide(page, "T2004");
    await expect(box(popup(page))).toHaveValue("");
    await expect(add(page)).toBeDisabled();
    await box(popup(page)).fill("20");
    await add(page).click();
    await confirm(page);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]!.path).toBe("/admin/trips/T2004/driver-bonus");
    expect(sent[0]!.body).toMatchObject({ amount: SEK(2000) });
  });

  test(`${map.name} map: the amount stays in its ride's box while the page is read again, and goes to that ride`, async ({ page }) => {
    const sent = await start(page, map.at);
    await openRide(page, "T2003");
    await box(popup(page)).fill("50");
    const read = page.waitForResponse((answer) => /\/T2003\/offers$/.test(new URL(answer.url()).pathname));
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await read;
    await expect(box(popup(page))).toHaveValue("50");
    await add(page).click();
    await confirm(page);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]!.path).toBe("/admin/trips/T2003/driver-bonus");
    expect(sent[0]!.body).toMatchObject({ amount: SEK(5000) });
  });
}

test("Dashboard map: an amount typed for one ride does not go with the next ride's offer", async ({ page }) => {
  const sent = await start(page, MAPS[0]!.at);
  await openRide(page, "T2003");
  await box(popup(page)).fill("50");
  await openRide(page, "T2004");
  await popup(page).getByRole("button", { name: "Nearby driver", exact: true }).click();
  await popup(page).getByRole("button", { name: /^Send exclusive offer/ }).click();
  await confirm(page);
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]!.path).toBe("/admin/trips/T2004/assign");
  expect(sent[0]!.body["driverBonus"]).toBeUndefined();
});

test("booked rides: an amount and a note typed for one ride are not in the next ride's boxes", async ({ page }) => {
  const sent = await start(page, "/reservations");
  const row = (tripId: string) => page.getByTestId(`resv-${tripId}`);
  const raise = (tripId: string) => row(tripId).locator('[data-command="admin.reservation.raise"]');
  await raise("T3001").first().click();
  await row("T3001").getByLabel("Amount to add").fill("50");
  await row("T3001").getByLabel("Reason").fill("Far away");
  await raise("T3002").first().click();
  await expect(row("T3002").getByLabel("Amount to add")).toHaveValue("");
  await expect(row("T3002").getByLabel("Reason")).toHaveValue("");
  await expect(raise("T3002").last()).toBeDisabled();
  await row("T3002").getByLabel("Amount to add").fill("20");
  await raise("T3002").last().click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]!.path).toContain("/T3002/");
  expect(sent[0]!.body).toMatchObject({ amount: SEK(2000) });
  expect(sent[0]!.body["note"]).toBeUndefined();
});

test("booked rides: closing and opening the same ride again keeps what was typed for it", async ({ page }) => {
  await start(page, "/reservations");
  const row = page.getByTestId("resv-T3001");
  const raise = row.locator('[data-command="admin.reservation.raise"]');
  await raise.first().click();
  await row.getByLabel("Amount to add").fill("50");
  await row.getByRole("button", { name: "Close" }).click();
  await raise.first().click();
  await expect(row.getByLabel("Amount to add")).toHaveValue("50");
});

test("booked rides: a note typed for one ride does not go with another ride's Send to drivers now", async ({ page }) => {
  const sent = await start(page, "/reservations");
  const row = (tripId: string) => page.getByTestId(`resv-${tripId}`);
  await row("T3001").locator('[data-command="admin.reservation.raise"]').first().click();
  await row("T3001").getByLabel("Reason").fill("Far away");
  await row("T3002").locator('[data-command="admin.reservation.dispatchNow"]').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]!.path).toContain("/T3002/");
  expect(sent[0]!.body["reason"]).toBeUndefined();
});

// --- (D) the button is never on between the answer and the emptied box ---
type Form = { name: string; at: string; open?: (page: Page) => Promise<void>; box: (page: Page) => Locator; button: (page: Page) => Locator; rest?: (page: Page) => Promise<void>; asks: boolean };
const panel = (page: Page) => page.getByTestId("assign-panel");
const openPanel = async (page: Page) => { await page.getByRole("button", { name: /^Nearby drivers for / }).first().click(); await expect(panel(page)).toBeVisible(); };
const FORMS: Form[] = [
  { name: "radar to ticked drivers", at: "/trips/T2003", open: openPanel, asks: false, box: (page) => box(panel(page)), button: (page) => panel(page).locator(".as-radar-bar").getByRole("button", { name: /Send to radar/ }), rest: (page) => panel(page).getByRole("checkbox", { name: "Select Anna for the radar" }).click() },
  { name: "money for the driver", at: "/trips/T2003", open: openPanel, asks: true, box: (page) => box(panel(page)), button: (page) => panel(page).locator('[data-testid="driver-bonus-box"] [data-command="admin.trip.driverBonus"]') },
  { name: "exclusive offer", at: "/trips/T2003", open: openPanel, asks: true, box: (page) => box(panel(page)), button: (page) => panel(page).getByRole("button", { name: "Assign Bo" }) },
  { name: "offer from the map", at: MAPS[0]!.at, asks: true, open: async (page) => { await openRide(page, "T2003"); await popup(page).getByRole("button", { name: "Nearby driver", exact: true }).click(); }, box: (page) => box(popup(page)), button: (page) => popup(page).getByRole("button", { name: /^Send exclusive offer/ }) },
  { name: "money to a rider's wallet", at: "/riders/R501?tab=wallet", asks: true, box: (page) => page.getByLabel("Wallet amount"), button: (page) => page.getByTestId("live-wallet-credit").locator('[data-command="admin.rider.walletCredit"]') },
];
for (const form of FORMS) test(`${form.name}: the button is not on while the sent amount still stands`, async ({ page }) => {
  const sent = await start(page, form.at);
  await form.open?.(page);
  await form.box(page).fill("50");
  await form.rest?.(page);
  // Every state the page draws: is the button on while the box still holds the sent amount, after the press?
  const button = (await form.button(page).elementHandle())!;
  const input = (await form.box(page).elementHandle())!;
  await expect(form.button(page)).toBeEnabled();
  await page.evaluate(([button, input]) => {
    const seen = ((window as any).__seen = { off: false, onWithAmount: 0 });
    const look = () => {
      if ((button as HTMLButtonElement).disabled) { seen.off = true; return; }
      if (seen.off && (input as HTMLInputElement).value !== "") seen.onWithAmount += 1;
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  }, [button, input] as const);
  await form.button(page).click();
  if (form.asks) await confirm(page);
  await expect.poll(() => sent.length).toBe(1);
  await expect(form.box(page)).toHaveValue("");
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  const seen = await page.evaluate(() => (window as any).__seen as { off: boolean; onWithAmount: number });
  expect(seen).toEqual({ off: true, onWithAmount: 0 });
  expect(sent).toHaveLength(1);
});

test("radar to ticked drivers: a press at the first instant the button is on again sends no money twice", async ({ page }) => {
  const form = FORMS[0]!;
  const sent = await start(page, form.at);
  await form.open!(page);
  await form.box(page).fill("50");
  await form.rest!(page);
  await page.evaluate((button) => {
    let off = false, pressed = false;
    new MutationObserver(() => {
      if ((button as HTMLButtonElement).disabled) { off = true; return; }
      if (off && !pressed) { pressed = true; (button as HTMLButtonElement).click(); }
    }).observe(button, { attributes: true });
  }, (await form.button(page).elementHandle())!);
  await form.button(page).click();
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  await expect(form.box(page)).toHaveValue("");
  await page.waitForTimeout(500);
  expect(sent.filter((one) => one.body["driverBonus"])).toHaveLength(1);
});
