import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, COMPLETED_TRIP, DRIVER, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * ORDER 29: what was started under one sign-in ends with it. A command, a read or a renewal of the sign-in that is still on
 * its way when the admin signs out never goes on under the next admin's sign-in, and its late answer changes nothing.
 */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...new Set([...ADMIN.permissions, "settings.read", "settings.edit", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "drivers.edit", "drivers.manage", "riders.edit", "dispatch.read", "dispatch.edit", "dispatch.control"])];
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };
const BOOKED = { ...ACTIVE_TRIP, tripId: "T3001", kind: "scheduled", status: "requested", version: 5, driver: undefined, scheduledAt: "2099-01-01T08:00:00Z", reservation: { mode: "list", dispatchAt: "2099-01-01T07:40:00Z", freeChangeUntil: "2099-01-01T07:00:00Z", noDriver: true } };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
type Sent = { method: string; path: string; token: string };

/** Each admin gets an own sign-in ("A1" / "B1"); every call is written down with the sign-in it carried. `slow` = held until go(). */
async function world(page: Page, { expiresIn = 900, idle = 900 } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [structuredClone(FINISHED), structuredClone(BOOKED)] as never, riders: [{ ...RIDERS[0] }], drivers: [{ ...DRIVER, accountStatus: "active", onlineStatus: "online" }] as never });
  await fakeSettings(page);
  const sent: Sent[] = [];
  const held: Array<() => void> = [];
  const w = { who: "A", slow: null as ((request: Request) => boolean) | null, sent, commands: () => sent.filter((call) => call.method !== "GET" && !/\/auth\/|telemetry/.test(call.path)), held, go: () => { w.slow = null; for (const release of held.splice(0)) release(); } };
  const answer = (who: string, n: string) => ({ accessToken: `${who}${n}`, refreshToken: `refresh-${who}`, expiresIn: who === "A" ? expiresIn : 900, actor: "admin", admin: { ...ADMIN, ...state.admin, adminId: who === "A" ? "A1" : "A2", name: who === "A" ? "First Admin" : "Second Admin", idleTimeoutSeconds: who === "A" ? idle : 900 } });
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fallback();
    const token = (request.headers().authorization ?? "").replace("Bearer ", "");
    sent.push({ method: request.method(), path, token });
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (w.slow?.(request)) await new Promise<void>((done) => held.push(done));
    if (path.endsWith("/auth/sign-in")) return json(answer(w.who, "1"));
    if (path.endsWith("/auth/refresh")) return json(answer((request.postDataJSON() as { refreshToken: string }).refreshToken.slice(-1), "2"));
    if (path.endsWith("/dispatch-control")) return json({ zoneId: "Z001", paused: request.method() === "PUT", mode: null, version: 1 });
    return route.fallback({ headers: { ...request.headers(), authorization: "Bearer access-1" } });
  });
  return w;
}
type World = Awaited<ReturnType<typeof world>>;
/** A signs out while it is on its way, B signs in on the same page, and only then the late answer comes. */
async function changeAdmin(page: Page, w: World, idle = false) {
  await expect.poll(() => w.held.length, { message: "something is on its way" }).toBeGreaterThan(0);
  w.slow = null;
  // While a command button works the page's own "Sign out" waits; the sign-out after a time without use does not.
  if (idle) await page.clock.runFor(16_000);
  else await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  w.who = "B";
  await page.getByLabel("Email").fill("owner@movera.se");
  await page.getByLabel("Password").fill("correct-horse");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect.poll(() => signedIn(page)).toBe("A2");
  w.go();
  await page.waitForTimeout(1500);
}
const signedIn = (page: Page) => page.evaluate(() => (JSON.parse(sessionStorage.getItem("movera-admin-live-session") ?? "{}") as { admin?: { adminId: string } }).admin?.adminId);
const read = (part: string) => (request: Request) => request.method() === "GET" && new URL(request.url()).pathname.endsWith(part);

const PRESSES: Array<{ name: string; at: string; slow: string; idle?: boolean; press: (page: Page) => Promise<void> }> = [
  { name: "a refund", at: "/trips/T2008", slow: "/admin/trips/T2008", press: async (page) => {
    const money = page.getByTestId("live-trip-money");
    await money.getByLabel("Refund amount").fill("10");
    await money.getByLabel("Why", { exact: true }).fill("Wrong route");
    await money.getByLabel("Goodwill").check();
    await money.getByRole("button", { name: "Give money back" }).click();
  } },
  { name: "a driver pay change", at: "/trips/T2008", slow: "/admin/trips/T2008", press: async (page) => {
    const money = page.getByTestId("live-trip-money");
    await money.getByLabel("Driver pay change").fill("+10");
    await money.getByLabel("Reason for the pay change").fill("Long wait");
    await money.getByRole("button", { name: "Change pay" }).click();
  } },
  { name: "the dispatch pause of a zone", at: "/dispatch?view=live", slow: "/dispatch-control", idle: true, press: async (page) => {
    await page.getByRole("button", { name: "Pause Stockholm County" }).click();
    await page.locator(".modal.open").getByRole("button", { name: /Confirm/ }).click();
  } },
  { name: "a booked ride given to a driver", at: "/reservations", slow: "/admin/trips/T3001", idle: true, press: async (page) => {
    const row = page.getByTestId("resv-T3001");
    await row.getByRole("button", { name: "Give to a driver" }).click();
    await row.getByLabel("Driver", { exact: true }).selectOption({ index: 1 });
    await row.locator('[data-command="admin.reservation.assign"]').last().click();
    const dialog = page.locator(".modal.open");
    if (await dialog.count()) await dialog.getByRole("button", { name: /Confirm/ }).click();
  } },
];
for (const { name, at, slow, idle, press } of PRESSES) test(`${name} that still reads the record when the admin signs out is never sent under the next admin's sign-in`, async ({ page }) => {
  const w = await world(page, idle ? { idle: 2 } : {});
  if (idle) await page.clock.install();
  await signIn(page, "Dashboard");
  await page.goto(at);
  await page.waitForLoadState("networkidle");
  w.slow = read(slow);
  await press(page);
  await changeAdmin(page, w, idle);
  expect(w.commands()).toEqual([]);
});

const suspend = async (page: Page) => {
  await page.getByRole("button", { name: "Suspend", exact: true }).click();
  const dialog = page.locator(".modal.open");
  const reason = dialog.getByLabel(/^Reason/);
  if (await reason.count()) { if ((await reason.evaluate((el) => el.tagName)) === "SELECT") await reason.selectOption({ index: 1 }); else await reason.fill("Safety check"); }
  const typed = dialog.getByLabel(/^Type .+ to confirm$/);
  if (await typed.count()) await typed.fill("D1001");
  await dialog.getByRole("button", { name: /Confirm/ }).click();
};
test("a driver's suspension that waits for the renewed sign-in is never sent under the next admin's, and the late renewal does not bring the first admin back", async ({ page }) => {
  const w = await world(page, { expiresIn: 40, idle: 2 });
  await page.clock.install();
  await signIn(page, "Dashboard");
  await page.goto("/drivers/D1001");
  await expect(page.getByRole("button", { name: "Suspend", exact: true })).toBeEnabled();
  w.slow = (request) => request.url().endsWith("/auth/refresh");
  await page.clock.fastForward(11_000); // 29 seconds left: the next call renews the sign-in first
  await suspend(page);
  await changeAdmin(page, w, true);
  await page.clock.runFor(2_000);
  expect(w.commands()).toEqual([]);
  expect(await signedIn(page)).toBe("A2");
  const from = w.sent.length;
  await page.getByRole("link", { name: "Trips" }).first().click();
  await expect.poll(() => w.sent.slice(from).filter((call) => call.path.endsWith("/admin/trips")).map((call) => call.token)).toContain("B1");
  expect(w.sent.slice(from).filter((call) => call.token.startsWith("A"))).toEqual([]);
  expect(await signedIn(page)).toBe("A2");
});

test("a list the first admin was still reading is read anew for the next one, not handed over", async ({ page }) => {
  const w = await world(page);
  await signIn(page, "Dashboard");
  w.slow = (request) => read("/admin/trips")(request) && request.headers().authorization === "Bearer A1";
  await page.getByRole("link", { name: "Trips" }).first().click();
  await expect.poll(() => w.held.length).toBeGreaterThan(0);
  const before = w.sent.length;
  await page.getByRole("button", { name: "Sign out" }).click();
  w.who = "B";
  await page.getByLabel("Email").fill("owner@movera.se");
  await page.getByLabel("Password").fill("correct-horse");
  await page.getByRole("button", { name: "Sign in" }).click();
  // The first admin's answers are still held: the next admin has an own read already.
  await expect.poll(() => w.sent.slice(before).filter((call) => call.path.endsWith("/admin/trips")).map((call) => call.token)).toContain("B1");
  expect(w.held.length).toBeGreaterThan(0);
  w.go();
});

test("two tabs: the first admin's tab keeps its own sign-in when another admin signs in on the other tab", async ({ page, context }) => {
  const other = await context.newPage();
  const mine = await world(page);
  const theirs = await world(other);
  await signIn(page, "Dashboard");
  await signIn(other, "Dashboard");
  for (const tab of [page, other]) await tab.goto("/trips/T2008");
  await expect(page.getByTestId("live-trip-money").getByLabel("Refund amount")).toBeVisible();
  await page.waitForLoadState("networkidle");
  mine.slow = read("/admin/trips/T2008");
  await PRESSES[0]!.press(page);
  await expect.poll(() => mine.held.length).toBeGreaterThan(0);
  await other.getByRole("button", { name: "Sign out" }).click();
  theirs.who = "B";
  await other.getByLabel("Email").fill("owner@movera.se");
  await other.getByLabel("Password").fill("correct-horse");
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect.poll(() => signedIn(other)).toBe("A2");
  mine.go();
  await expect.poll(() => mine.commands().map((call) => call.token)).toEqual(["A1"]);
  expect(theirs.commands()).toEqual([]);
  expect(await signedIn(page)).toBe("A1");
});
