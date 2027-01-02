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

/* L's NO on 7aa14640 ("WRONG AMOUNT"): a held press never sends another amount, and the page never says a false done. */
test("L proof 1: refund 10 kr gets no answer, the form now says 5 kr: nothing is sent; the box asks; 'send the earlier one again' sends 10 kr and says so", async ({ page }) => {
  const { presses, moved } = await open(page, "refund", { refundId: "rfd_1", tripId: "T2008", status: "done", reason: "Wrong route", amount: SEK(1000), destination: "wallet" });
  const money = page.getByTestId("live-trip-money");
  const fill = async (sum: string) => {
    await money.getByLabel("Refund amount").fill(sum);
    await money.getByLabel("Why", { exact: true }).fill("Wrong route");
    await money.getByLabel("Goodwill").check();
  };
  await fill("10");
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect.poll(() => presses.length).toBe(1);
  await fill("5");
  await money.getByRole("button", { name: "Give money back" }).click();
  const box = page.getByTestId("held-money");
  await expect(box).toContainText("A payment got no answer");
  await expect(box.getByTestId("held-money-what")).toHaveText("Refund · Ride T2008");
  await expect(box).toContainText("10,00 kr");
  if (process.env.HELD_SHOT) await page.screenshot({ path: process.env.HELD_SHOT });
  await expect(money.getByRole("alert").first()).toContainText("An earlier request got no answer");
  await expect(box.getByRole("button")).toHaveText(["Send the earlier one again", "Drop it"]);
  expect(presses).toHaveLength(1);
  await expect(money.getByText(/Refund made/)).toHaveCount(0);
  await box.getByRole("button", { name: "Send the earlier one again" }).click();
  await expect(box.getByRole("status")).toContainText("Sent: 10,00 kr.");
  expect(presses).toHaveLength(2);
  expect(presses[1]!.key).toBe(presses[0]!.key);
  expect(presses[1]!.body).toBe(presses[0]!.body);
  expect(moved.count).toBe(1);
  await expect(box.getByTestId("held-money-item")).toHaveCount(0);
});

test("L proof 2: wallet credit 100 kr gets no answer; a new credit of 200 kr is NOT sent and never says 'Added 200'; the box offers 'send the earlier one again'; after its answer 200 kr goes as a new request", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "finance.edit"] } });
  const presses: { key: string; body: string }[] = [];
  let lose = true;
  await page.route(`${API}/api/v1/admin/riders/*/wallet-credit`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    presses.push({ key: (await req.headerValue("idempotency-key")) ?? "", body: req.postData() ?? "" });
    if (lose) { lose = false; return route.abort("connectionreset"); }
    return json(route, 200, { ...RIDERS[0], riderId: "R501", version: 9 });
  });
  await signIn(page, "Dashboard");
  await page.goto("/riders/R501?tab=wallet");
  const credit = page.getByTestId("live-wallet-credit");
  const give = async (sum: string) => {
    await credit.getByLabel("Wallet amount").fill(sum);
    await credit.getByRole("button", { name: "Add money to wallet" }).click();
    const modal = page.locator(".modal.open").last();
    const reason = modal.getByLabel(/^Reason$/);
    if (await reason.count()) {
      if ((await reason.evaluate((el) => el.tagName)) === "SELECT") await reason.selectOption({ index: 1 });
      else await reason.fill("Driver was late");
    }
    const typed = modal.getByLabel(/^Type .+ to confirm$/);
    if (await typed.count()) await typed.fill("R501");
    await modal.getByRole("button", { name: "Confirm" }).click();
  };
  await give("100");
  await expect.poll(() => presses.length).toBe(1);
  await page.keyboard.press("Escape").catch(() => undefined);
  await give("200");
  const box = page.getByTestId("held-money");
  await expect(box).toContainText("100,00 kr");
  await expect(box.getByTestId("held-money-what")).toHaveText("Wallet credit · Rider R501");
  expect(presses).toHaveLength(1);
  await expect(page.getByText("Added 200")).toHaveCount(0);
  await expect(page.getByText("An earlier request got no answer").first()).toBeVisible();
  if (await page.locator(".modal.open").count()) await page.keyboard.press("Escape");
  await expect(box.getByRole("button")).toHaveText(["Send the earlier one again", "Drop it"]);
  if (process.env.HELD_SHOT) await page.screenshot({ path: process.env.HELD_SHOT.replace(".png", "-wallet.png") });
  await box.getByRole("button", { name: "Send the earlier one again" }).click();
  await expect(box.getByRole("status")).toContainText("Sent: 100,00 kr.");
  await expect(box.getByTestId("held-money-item")).toHaveCount(0);
  expect(presses).toHaveLength(2);
  expect(presses[1]).toEqual(presses[0]);
  await page.keyboard.press("Escape").catch(() => undefined);
  await give("200");
  await expect.poll(() => presses.length).toBe(3);
  expect(presses[2]!.key).not.toBe(presses[0]!.key);
  expect(presses[2]!.body).toContain('"amountMinor":20000');
});

test("a kept request is its admin's own: another admin on the same tab neither sees it nor sends it; the first admin finds it again", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { role: "super", permissions: [...PERMS, "riders.edit"] }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }] });
  await fakeSettings(page);
  const first = state.admin!;
  const keys: string[] = [];
  await page.route(`${API}/api/v1/admin/trips/T2008/refund`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    keys.push((await req.headerValue("idempotency-key")) ?? "");
    if (keys.length === 1) return route.abort("connectionreset");
    return json(route, 201, { refundId: "RF1", paymentId: "P1", tripId: "T2008", amount: SEK(1000), reason: "Wrong route", status: "done", createdAt: "2026-12-23T10:00:00Z" });
  });
  const box = page.getByTestId("held-money");
  const signInAs = async (admin: typeof first) => {
    state.admin = admin;
    await page.getByLabel("Email").fill("owner@movera.se");
    await page.getByLabel("Password").fill("correct-horse");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  };
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const money = page.getByTestId("live-trip-money");
  for (const amount of ["10", "5"]) {
    await money.getByLabel("Refund amount").fill(amount);
    await money.getByLabel("Why", { exact: true }).fill("Wrong route");
    await money.getByLabel("Goodwill").check();
    await money.getByRole("button", { name: "Give money back" }).click();
    await expect(money.getByRole("alert").first()).toBeVisible();
  }
  await expect(box).toContainText("Ride T2008");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(box).toHaveCount(0);
  await signInAs({ ...first, adminId: "A2", name: "Second Admin" });
  await expect(box).toHaveCount(0);
  expect(keys).toHaveLength(1);
  await page.getByRole("button", { name: "Sign out" }).click();
  await signInAs(first);
  await expect(box).toContainText("Ride T2008");
  await box.getByRole("button", { name: "Send the earlier one again" }).click();
  await expect(box.getByRole("status")).toContainText("Sent: 10,00 kr.");
  expect(keys).toEqual([keys[0], keys[0]]);
  // What was sent is the first admin's too: the next one does not read it.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(box).toHaveCount(0);
});

test("28b: a refund refused for too many attempts is corrected: the new amount goes, the first one never", async ({ page }) => {
  await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }] });
  await fakeSettings(page);
  const presses: Array<{ key: string; body: string }> = [];
  await page.route(`${API}/api/v1/admin/trips/T2008/refund`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    presses.push({ key: (await req.headerValue("idempotency-key")) ?? "", body: req.postData() ?? "" });
    if (presses.length === 1) return json(route, 429, { code: "rate_limited", message: "Too many attempts.", requestId: "r-429", retryable: true });
    return json(route, 201, { refundId: "RF1", paymentId: "P1", tripId: "T2008", amount: SEK(1000), reason: "Wrong route", status: "done", createdAt: "2026-12-23T10:00:00Z" });
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill("100");
  await money.getByLabel("Why", { exact: true }).fill("Wrong route");
  await money.getByLabel("Goodwill").check();
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect(money.getByRole("alert").first()).toBeVisible();
  await money.getByLabel("Refund amount").fill("10");
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect.poll(() => presses.length).toBe(2);
  expect(presses[1]!.body).toContain('"amountMinor":1000,');
  expect(presses[1]!.key).not.toBe(presses[0]!.key);
  await expect(page.getByTestId("held-money")).toHaveCount(0);
});

test("a kept request is its admin's own: another admin on the same tab neither sees it nor sends it; the first admin finds it again", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { role: "super", permissions: [...PERMS, "riders.edit"] }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }] });
  await fakeSettings(page);
  const first = state.admin!;
  const keys: string[] = [];
  await page.route(`${API}/api/v1/admin/trips/T2008/refund`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    keys.push((await req.headerValue("idempotency-key")) ?? "");
    if (keys.length === 1) return route.abort("connectionreset");
    return json(route, 201, { refundId: "RF1", paymentId: "P1", tripId: "T2008", amount: SEK(1000), reason: "Wrong route", status: "done", createdAt: "2026-12-23T10:00:00Z" });
  });
  const box = page.getByTestId("held-money");
  const signInAs = async (admin: typeof first) => {
    state.admin = admin;
    await page.getByLabel("Email").fill("owner@movera.se");
    await page.getByLabel("Password").fill("correct-horse");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  };
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const money = page.getByTestId("live-trip-money");
  for (const amount of ["10", "5"]) {
    await money.getByLabel("Refund amount").fill(amount);
    await money.getByLabel("Why", { exact: true }).fill("Wrong route");
    await money.getByLabel("Goodwill").check();
    await money.getByRole("button", { name: "Give money back" }).click();
    await expect(money.getByRole("alert").first()).toBeVisible();
  }
  await expect(box).toContainText("Ride T2008");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(box).toHaveCount(0);
  await signInAs({ ...first, adminId: "A2", name: "Second Admin" });
  await expect(box).toHaveCount(0);
  expect(keys).toHaveLength(1);
  await page.getByRole("button", { name: "Sign out" }).click();
  await signInAs(first);
  await expect(box).toContainText("Ride T2008");
  await box.getByRole("button", { name: "Send the earlier one again" }).click();
  await expect(box.getByRole("status")).toContainText("Sent: 10,00 kr.");
  expect(keys).toEqual([keys[0], keys[0]]);
  // What was sent is the first admin's too: the next one does not read it.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(box).toHaveCount(0);
});
