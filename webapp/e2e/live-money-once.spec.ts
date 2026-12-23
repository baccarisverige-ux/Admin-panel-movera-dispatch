import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn, type TripState } from "./live-fake";

/**
 * L-ADMIN-MONEY-SENT-TWICE (CRITICAL, leading 11:59; supervisor's NO on #519). The server DID the money step, but its
 * answer never reached the page (lost connection). The page reads the ride again (a newer version), the admin fills the
 * same form and presses again. The second press must be the SAME request (same Idempotency-Key, same body bytes), so the
 * server replays its first answer: the money moves once. The fake server below is idempotent the way the real one is
 * (movera-server src/http/idempotency.ts): one stored answer per key; a reused key with another body is 409
 * idempotency_key_reused.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "trips.intervene", "payments.refund", "finance.read", "finance.edit"];
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };

async function open(page: Page, suffix: string, answer: unknown) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  const stored = new Map<string, { body: string; answer: unknown }>();
  const presses: { key: string; body: string }[] = [];
  const moved = { count: 0 };
  await page.route(`${API}/api/v1/admin/trips/T2008/${suffix}`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const key = (await req.headerValue("idempotency-key")) ?? "";
    const body = req.postData() ?? "";
    presses.push({ key, body });
    const seen = stored.get(key);
    if (seen) return seen.body === body ? json(route, 201, seen.answer) : json(route, 409, { code: "conflict", message: "This Idempotency-Key was already used for a different request.", requestId: "r-409", retryable: false, reason: "idempotency_key_reused" });
    // The server does it: the money moves, the ride gets a newer version… and the answer is lost on the way.
    stored.set(key, { body, answer });
    moved.count += 1;
    bump(state);
    return route.abort("connectionreset");
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  return { presses, moved };
}
function bump(state: TripState) {
  const trip = state.trips.find((t) => t.tripId === "T2008") as { version: number } | undefined;
  if (trip) trip.version += 1;
}

test("part refund: answer lost, the ride is read again, second press: the same request, the money moves once", async ({ page }) => {
  const { presses, moved } = await open(page, "refund", { refundId: "rfd_1", tripId: "T2008", status: "done", reason: "Wrong route", amount: SEK(1000), destination: "wallet" });
  const money = page.getByTestId("live-trip-money");
  const fill = async () => {
    await money.getByLabel("Refund amount").fill("10");
    await money.getByLabel("Why", { exact: true }).fill("Wrong route");
    await money.getByLabel("Goodwill").check();
  };
  await fill();
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect.poll(() => presses.length).toBe(1);
  await expect(money.getByRole("alert").first()).toBeVisible();
  await page.evaluate(() => window.history.pushState({}, "", "/trips"));
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
  await page.evaluate(() => window.history.pushState({}, "", "/trips/T2008"));
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
  await expect(page.getByTestId("live-trip-money")).toBeVisible();
  await fill();
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect.poll(() => presses.length).toBe(2);
  await expect(money.getByRole("status").first()).toContainText("Refund made");
  expect(presses[1]!.key).toBe(presses[0]!.key);
  expect(presses[1]!.body).toBe(presses[0]!.body);
  expect(moved.count).toBe(1);
});

test("driver pay: answer lost, second press: the same request, the pay changes once", async ({ page }) => {
  const { presses, moved } = await open(page, "driver-pay", { tripId: "T2008", driverPay: SEK(7365) });
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Driver pay change").fill("+10");
  await money.getByLabel("Reason for the pay change").fill("Long wait");
  await money.getByRole("button", { name: "Change pay" }).click();
  await expect.poll(() => presses.length).toBe(1);
  await expect(money.getByRole("alert").first()).toBeVisible();
  await money.getByLabel("Driver pay change").fill("+10");
  await money.getByLabel("Reason for the pay change").fill("Long wait");
  await money.getByRole("button", { name: "Change pay" }).click();
  await expect.poll(() => presses.length).toBe(2);
  await expect(money.getByRole("status").first()).toContainText("Driver pay changed.");
  expect(presses[1]!.key).toBe(presses[0]!.key);
  expect(presses[1]!.body).toBe(presses[0]!.body);
  expect(moved.count).toBe(1);
});
