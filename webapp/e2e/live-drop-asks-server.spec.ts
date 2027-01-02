import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * ORDER 28 step 2 (owner 2 Jan 2027, "Ask server first"): "Drop it" asks the server what became of the request. It went
 * through: the page says so and the record is read again. It never ran: the form is free. No answer: it stays kept.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "trips.intervene", "payments.refund", "finance.read", "finance.edit"];
const split = (riderPaid: number, refunded: number) => ({ riderPaid: SEK(riderPaid), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(refunded) });
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(31800), moneySplit: split(31800, 0) };
const SHOTS = process.env.SETTLE_SHOTS;
const REFUND = { refundId: "RF1", paymentId: "P1", tripId: "T2008", amount: SEK(1000), reason: "Wrong route", status: "done", createdAt: "2026-12-23T10:00:00Z" };
type Seen = { keys: string[]; asks: Array<{ key: string; sentAgoMs: number; header: string | null }>; reads: number };

/** The first money press of each key gets no answer; `settle` = what the server says about it, in order ("lost" = no answer). */
async function open(page: Page, seen: Seen, settle: Array<Record<string, unknown> | number | "lost">) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }] });
  await fakeSettings(page);
  await page.route(`${API}/api/v1/admin/trips/T2008/{refund,driver-pay}`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    seen.keys.push((await request.headerValue("idempotency-key")) ?? "");
    return seen.keys.length === 1 ? route.abort("connectionreset") : json(route, 201, { ...REFUND, amount: SEK(500) });
  });
  await page.route(`${API}/api/v1/admin/request-keys/settle`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    seen.asks.push({ ...(request.postDataJSON() as { key: string; sentAgoMs: number }), header: await request.headerValue("idempotency-key") });
    const answer = settle.shift();
    if (answer === "lost") return route.abort("connectionreset");
    if (typeof answer === "number") return json(route, answer, { code: "unavailable", reason: "server_busy", message: "Busy.", requestId: "r1", retryable: true });
    return json(route, 200, answer);
  });
  page.on("request", (request) => { if (request.method() === "GET" && /\/admin\/trips\/T2008(\?|$)/.test(request.url())) seen.reads += 1; });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
}
async function giveBack(page: Page, amount: string) {
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill(amount);
  await money.getByLabel("Why", { exact: true }).fill("Wrong route");
  await money.getByLabel("Goodwill").check();
  await money.getByRole("button", { name: "Give money back" }).click();
}
/** A refund of 10 kr whose answer is lost, then a press of 5 kr that is not sent: the box is there. */
async function lose(page: Page, seen: Seen) {
  await giveBack(page, "10");
  await expect(page.getByTestId("live-trip-money").getByRole("alert").first()).toBeVisible();
  await giveBack(page, "5");
  await expect(page.getByTestId("held-money").getByRole("button")).toHaveText(["Send the earlier one again", "Drop it"]);
  expect(seen.keys).toHaveLength(1);
}
const fresh = (): Seen => ({ keys: [], asks: [], reads: 0 });

test("it went through: the page says what was sent, reads the ride again, and sends nothing", async ({ page }) => {
  const seen = fresh();
  await open(page, seen, [{ outcome: "ran", status: 201, answer: REFUND }]);
  const first = seen.reads;
  await lose(page, seen);
  await expect.poll(() => seen.reads, { message: "read again when the answer was lost" }).toBeGreaterThan(first);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/step2-box.png` });
  const before = seen.reads;
  const box = page.getByTestId("held-money");
  await box.getByRole("button", { name: "Drop it" }).click();
  await expect(box.getByRole("status")).toHaveText("Sent: 10,00 kr.");
  await expect(box.getByTestId("held-money-item")).toHaveCount(0);
  await expect.poll(() => seen.reads).toBeGreaterThan(before);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/step2-ran.png` });
  expect(seen.keys).toHaveLength(1);
  expect(seen.asks).toHaveLength(1);
  expect(seen.asks[0]).toMatchObject({ key: seen.keys[0], header: null });
  expect(Number.isInteger(seen.asks[0]!.sentAgoMs) && seen.asks[0]!.sentAgoMs >= 0 && seen.asks[0]!.sentAgoMs < 120_000).toBe(true);
});

test("it waits for a second admin: the page says so and files nothing again", async ({ page }) => {
  const seen = fresh();
  await open(page, seen, [{ outcome: "ran", status: 202, answer: { status: "pending_approval", approvalId: "AP1" } }]);
  await lose(page, seen);
  const box = page.getByTestId("held-money");
  await box.getByRole("button", { name: "Drop it" }).click();
  await expect(box.getByRole("status")).toHaveText("Sent: over the limit, it waits for a second admin.");
  expect(seen.keys).toHaveLength(1);
});

test("it never ran: the box goes away in both tabs, also when the other tab asks, and the next press is a new request", async ({ page, context }) => {
  const seen = fresh();
  const other = await context.newPage();
  await open(page, seen, []);
  await open(other, { ...fresh(), keys: seen.keys, asks: seen.asks }, [{ outcome: "never_ran" }]);
  await lose(page, seen);
  const box = other.getByTestId("held-money");
  await expect(box.getByRole("button")).toHaveText(["Drop it"]);
  await box.getByRole("button", { name: "Drop it" }).click();
  for (const tab of [page, other]) await expect(tab.getByTestId("held-money")).toHaveCount(0);
  expect(seen.asks.map((ask) => ask.key)).toEqual([seen.keys[0]]);
  await giveBack(page, "5");
  await expect.poll(() => seen.keys.length).toBe(2);
  expect(seen.keys[1]).not.toBe(seen.keys[0]);
});

test("the server is busy or does not answer: it stays kept and can be asked again; both buttons wait meanwhile", async ({ page }) => {
  const seen = fresh();
  await open(page, seen, [503, "lost", { outcome: "let_go" }]);
  await lose(page, seen);
  const box = page.getByTestId("held-money");
  for (const count of [1, 2]) {
    await box.getByRole("button", { name: "Drop it" }).click();
    await expect.poll(() => seen.asks.length).toBe(count);
    await expect(box.getByRole("alert")).toBeVisible();
    await expect(box.getByRole("button")).toHaveText(["Send the earlier one again", "Drop it"]);
  }
  let go!: () => void;
  const wait = new Promise<void>((done) => { go = done; });
  await page.route(`${API}/api/v1/admin/request-keys/settle`, async (route) => { await wait; await route.fallback(); });
  await box.getByRole("button", { name: "Drop it" }).click();
  for (const button of await box.getByRole("button").all()) await expect(button).toBeDisabled();
  go();
  await expect(box).toHaveCount(0);
  expect(seen.keys).toHaveLength(1);
});

test("after 23 hours the server is not asked: 'Drop it' lets go by hand", async ({ page }) => {
  const seen = fresh();
  await open(page, seen, []);
  await lose(page, seen);
  await page.reload(); // now only the browser knows it, and the time it was sent is there to change
  await expect(page.getByTestId("held-money")).toBeVisible();
  await page.evaluate(() => {
    for (const name of Object.keys(localStorage)) if (name.includes("kept-money")) localStorage.setItem(name, JSON.stringify({ ...JSON.parse(localStorage.getItem(name)!), at: Date.now() - 23 * 60 * 60_000 }));
  });
  await page.reload();
  const box = page.getByTestId("held-money");
  await box.getByRole("button", { name: "Drop it" }).click();
  await expect(box.getByRole("status")).toContainText("Dropped here only");
  expect(seen.asks).toHaveLength(0);
});

test("a driver pay change that got no answer says its amount in the box", async ({ page }) => {
  const seen = fresh();
  await open(page, seen, []);
  const money = page.getByTestId("live-trip-money");
  for (const reason of ["Long wait", "Long wait at the door"]) {
    await money.getByLabel("Driver pay change").fill("-20");
    await money.getByLabel("Reason for the pay change").fill(reason);
    await money.getByRole("button", { name: "Change pay" }).click();
    await expect(money.getByRole("alert").first()).toBeVisible();
  }
  const box = page.getByTestId("held-money");
  await expect(box).toContainText("Driver pay change · Ride T2008");
  await expect(box).toContainText("20,00 kr");
  await expect(box).not.toContainText("no amount");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/step2-driver-pay.png` });
});
