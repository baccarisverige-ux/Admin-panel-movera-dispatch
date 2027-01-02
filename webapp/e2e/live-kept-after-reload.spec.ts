import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * ORDER 28 step 1b (ii): a money request whose answer never came is still known after a reload and in the admin's other
 * tabs: the box at the top shows it, and the same form sends nothing. Only the tab that pressed can send it again.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "trips.intervene", "payments.refund", "finance.read", "finance.edit"];
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };
const SHOTS = process.env.KEPT_SHOTS;

async function open(page: Page, keys: string[], pays: string[]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }] });
  await fakeSettings(page);
  await page.route(`${API}/api/v1/admin/trips/T2008/{refund,driver-pay}`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const key = (await request.headerValue("idempotency-key")) ?? "";
    if (request.url().endsWith("/driver-pay")) { pays.push(key); return json(route, 200, { ...FINISHED, version: 9 }); }
    keys.push(key);
    if (keys.length === 1) return route.abort("connectionreset");
    return json(route, 201, { refundId: "RF1", paymentId: "P1", tripId: "T2008", amount: SEK(1000), reason: "Wrong route", status: "done", createdAt: "2026-12-23T10:00:00Z" });
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
}
async function giveBack(page: Page, amount = "10") {
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill(amount);
  await money.getByLabel("Why", { exact: true }).fill("Wrong route, says Sara");
  await money.getByLabel("Goodwill").check();
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect(money.getByRole("alert").first()).toBeVisible();
}

test("after a reload the box still shows it, the same form sends nothing, another command goes, and the browser keeps no text", async ({ page }) => {
  const keys: string[] = [];
  const pays: string[] = [];
  await open(page, keys, pays);
  await giveBack(page);
  await page.reload();
  const box = page.getByTestId("held-money");
  await expect(box).toContainText("Refund · Ride T2008");
  await expect(box).toContainText("10,00 kr");
  await expect(box.getByRole("button")).toHaveText(["Drop it"]);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/after-reload.png` });
  for (const amount of ["10", "5"]) await giveBack(page, amount);
  await expect(page.getByTestId("live-trip-money").getByRole("alert").first()).toContainText("An earlier request got no answer");
  expect(keys).toHaveLength(1);
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(kept).toContain(keys[0]);
  for (const text of ["Wrong route", "Sara", "owner@movera.se"]) expect(kept).not.toContain(text);
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Driver pay change").fill("+20");
  await money.getByLabel("Reason for the pay change").fill("Long wait");
  await money.getByRole("button", { name: "Change pay" }).click();
  await expect.poll(() => pays.length).toBe(1);
  await expect(box).toBeVisible();
});

test("the admin's other tab shows it at once and sends nothing; sent again in its own tab, it is gone in both", async ({ page, context }) => {
  const keys: string[] = [];
  const pays: string[] = [];
  const other = await context.newPage();
  await open(page, keys, pays);
  await open(other, keys, pays);
  await expect(other.getByTestId("held-money")).toHaveCount(0);
  await giveBack(page);
  await expect(other.getByTestId("held-money")).toContainText("Refund · Ride T2008");
  await expect(other.getByTestId("held-money").getByRole("button")).toHaveText(["Drop it"]);
  await giveBack(other);
  expect(keys).toHaveLength(1);
  await giveBack(page, "5");
  await page.getByTestId("held-money").getByRole("button", { name: "Send the earlier one again" }).click();
  await expect(page.getByTestId("held-money").getByRole("status")).toContainText("Sent: 10,00 kr.");
  expect(keys).toEqual([keys[0], keys[0]]);
  await expect(other.getByTestId("held-money")).toHaveCount(0);
});

test("a request of 23 hours ago: no second sending, only 'Drop it', in the tab that pressed and after a reload", async ({ page }) => {
  const keys: string[] = [];
  const start = new Date("2026-12-23T10:00:00Z");
  await page.clock.install({ time: start });
  await open(page, keys, []);
  await giveBack(page);
  await giveBack(page, "5");
  const box = page.getByTestId("held-money");
  await expect(box.getByRole("button")).toHaveText(["Send the earlier one again", "Drop it"]);
  await page.clock.setSystemTime(new Date(start.getTime() + 23 * 60 * 60_000 + 60_000));
  await page.clock.runFor(16_000); // the box looks again every 15 seconds
  // The session ended long ago: the admin signs in again on the same tab, without a reload.
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email").fill("owner@movera.se");
  await page.getByLabel("Password").fill("correct-horse");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(box.getByRole("button")).toHaveText(["Drop it"]);
  await expect(box).toContainText("Check the record before you choose.");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/after-23-hours.png` });
  expect(keys).toHaveLength(1);
  await page.reload();
  await expect(box.getByRole("button")).toHaveText(["Drop it"]);
  await box.getByRole("button", { name: "Drop it" }).click();
  await expect(box.getByTestId("held-money-item")).toHaveCount(0);
  await expect(box.getByRole("status")).toContainText("Dropped here only: this does not take back money that may already have moved.");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((name) => name.includes("kept-money")))).toEqual([]);
  expect(keys).toHaveLength(1);
});
