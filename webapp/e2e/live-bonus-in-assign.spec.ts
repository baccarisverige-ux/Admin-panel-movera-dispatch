import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * M24 + R14 (contract 0.18.298 adminApproval.partB.bonusInside): money typed for the driver goes with an Exclusive or
 * Radar send. When it waits for a second admin the page says the send went out AND that the money waits; the only
 * admin's code repeats the very send that was refused.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const WAITS = "Over the limit: waiting for a second admin.";
const PERMS = [...ADMIN.permissions, "settings.read", "dispatch.edit", "trips.intervene", "finance.read", "finance.edit", "approval.decide"];
const TRIP = { ...ACTIVE_TRIP, tripId: "T2003", status: "searching", version: 2, driverId: undefined, driver: undefined, acceptedAt: undefined, riderId: "R501", createdAt: new Date(Date.now() - 4 * 60_000).toISOString() };
const bonusApproval = { status: "pending_approval", approvalId: "apr_9", action: "money.driver_bonus", targetId: "T2003", requestedAt: "2026-12-25T10:00:00Z" };
type Mode = "under" | "waits" | "only_admin";
type Post = { path: string; body: Record<string, unknown> };

async function open(page: Page, mode: Mode) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions: PERMS }, trips: [structuredClone(TRIP)] as never });
  await fakeSettings(page);
  const posts: Post[] = [];
  const state = { mode };
  // As the server does it: Priority chosen with the bonus goes on the trip and its offers, or waits with the bonus.
  const trip: Record<string, unknown> = { ...TRIP, driverBonus: { amountMinor: 1000, currency: "SEK" } };
  const offers: Array<Record<string, unknown>> = [];
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/payments/second-approval") && req.method() === "GET") return json(route, 200, { on: true, maxMinor: { SEK: 2000 }, defaults: { on: true, maxMinor: { SEK: 2000 } } });
    if (path.endsWith("/auth/totp") && req.method() === "GET") return json(route, 200, { enrolled: true, enrolledAt: "2026-12-16T09:00:00Z", recoveryCodesLeft: 10, required: false });
    if (path.endsWith("/nearby-drivers")) return json(route, 200, { scope: "zone", items: ["Anna", "Bo"].map((firstName, i) => ({ driverId: `D100${i + 1}`, firstName, onlineStatus: "online", location: { lat: 59.333, lng: 18.064, measuredAt: new Date().toISOString() }, distanceMeters: 900 + i * 500, pickupEtaSeconds: 180, zoneId: "Z001", categoryIds: ["standard"] })) });
    if (path.endsWith("/trips/T2003") && req.method() === "GET") return json(route, 200, trip);
    if (path.endsWith("/trips/T2003/offers")) return json(route, 200, { items: offers, nextCursor: null });
    if (req.method() !== "POST" || !/\/trips\/[^/]+\/(assign|radar-group|driver-bonus)$/.test(path)) return route.fallback();
    const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    posts.push({ path: path.split("/").pop()!, body });
    const money = Boolean(body.driverBonus ?? body.amount);
    if (money && state.mode === "only_admin" && !body.secondFactor) return json(route, 403, { code: "forbidden", reason: "second_factor_required", message: "x", requestId: "r", retryable: false });
    const wait = money && state.mode === "waits" ? { bonusApproval } : {};
    const priority = Boolean(body.priority) && state.mode !== "waits";
    if (path.endsWith("/assign")) {
      Object.assign(trip, { status: "offered", version: 3, ...(priority ? { priority } : {}) });
      offers.push({ offerId: "O1", tripId: "T2003", driverId: body.driverId, kind: "assigned", status: "open", createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(), fare: TRIP.fare, ...(priority ? { priority } : {}) });
      return json(route, 200, { ...trip, ...wait });
    }
    if (path.endsWith("/radar-group")) return json(route, 200, { groupId: "rg_1", tripId: "T2003", offers: [{ groupId: "rg_1" }], expiresAt: new Date(Date.now() + 20_000).toISOString(), projection: TRIP, ...wait });
    return json(route, 200, { ...TRIP, version: 3, ...wait });
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2003");
  await page.getByRole("button", { name: /^Nearby drivers for / }).first().click();
  const panel = page.getByTestId("assign-panel");
  await expect(panel).toBeVisible();
  const amount = panel.getByTestId("driver-bonus-box").locator("input[type=number]").first();
  await amount.fill("50");
  return { panel, amount, posts, state };
}
async function confirm(page: Page) {
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel("Reason", { exact: true });
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
}
async function assign(page: Page, panel: Locator, name: string) {
  await panel.getByRole("button", { name: `Assign ${name}` }).click();
  await confirm(page);
}
async function radar(panel: Locator, name: string) {
  await panel.getByRole("checkbox", { name: `Select ${name} for the radar` }).click();
  await panel.locator(".as-radar-bar").getByRole("button", { name: "Send to radar" }).click();
}

test("assign: a waiting bonus says the offer went out and that the money waits; the typed money is emptied", async ({ page }) => {
  const { panel, amount, posts } = await open(page, "waits");
  await assign(page, panel, "Bo");
  await expect(panel.getByText(`Exclusive offer sent to Bo. ${WAITS}`)).toBeVisible();
  await expect(amount).toHaveValue("");
  await expect(panel.getByTestId("self-approve")).toHaveCount(0);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ path: "assign", body: { driverId: "D1002", driverBonus: { amountMinor: 5000, currency: "SEK" }, approvalAware: true } });
});

test("radar: a waiting bonus says both, from the ticked drivers and from the radar sender", async ({ page }) => {
  const { panel, amount, posts } = await open(page, "waits");
  await radar(panel, "Anna");
  await expect(panel.getByText(`Sent to the radar of 1 driver. ${WAITS}`)).toBeVisible();
  await expect(amount).toHaveValue("");
  await amount.fill("50");
  await panel.getByTestId("radar-sender").getByRole("button", { name: /Send radar/ }).click();
  await expect(panel.getByText(new RegExp(`ride was sent to .*${WAITS}`))).toBeVisible();
  expect(posts.map((post) => [post.path, post.body.approvalAware])).toEqual([["radar-group", true], ["radar-group", true]]);
});

test("a bonus under the limit reads as today", async ({ page }) => {
  const { panel } = await open(page, "under");
  await assign(page, panel, "Bo");
  await expect(panel.getByText("Exclusive offer sent to Bo.", { exact: true })).toBeVisible();
  await expect(page.getByText(WAITS)).toHaveCount(0);
});

test("the only admin: the code repeats the refused offer to the SAME driver, once, never the bonus call", async ({ page }) => {
  const { panel, amount, posts } = await open(page, "only_admin");
  await assign(page, panel, "Bo");
  const self = panel.getByTestId("driver-bonus-box").getByTestId("self-approve");
  await expect(self).toBeVisible();
  await expect(amount).toHaveValue("50");
  await self.getByLabel("Reason").fill("Long pickup");
  await self.getByLabel("Your two-step code (only admin)").fill("654321");
  await self.getByRole("button", { name: "Approve it myself" }).dblclick();
  await expect(self).toContainText("Exclusive offer sent to Bo.");
  await expect(amount).toHaveValue("");
  expect(posts.map((post) => post.path)).toEqual(["assign", "assign"]);
  expect(posts[1]!.body).toMatchObject({ driverId: "D1002", driverBonus: { amountMinor: 5000, currency: "SEK" }, approvalAware: true, note: "Long pickup", secondFactor: { totpCode: "654321" } });
});

test("the only admin: the code repeats a refused radar to the same drivers", async ({ page }) => {
  const { panel, posts } = await open(page, "only_admin");
  await radar(panel, "Anna");
  const self = panel.getByTestId("driver-bonus-box").getByTestId("self-approve");
  await self.getByLabel("Reason").fill("Long pickup");
  await self.getByLabel("Your two-step code (only admin)").fill("654321");
  await self.getByRole("button", { name: "Approve it myself" }).click();
  await expect(self).toContainText("Sent to the radar of 1 driver.");
  expect(posts.map((post) => post.path)).toEqual(["radar-group", "radar-group"]);
  expect(posts[1]!.body).toMatchObject({ driverIds: ["D1001"], secondFactor: { totpCode: "654321" } });
});

test("the only admin: changed money or a closed panel drops the refused send, and the code field with it", async ({ page }) => {
  const { panel, amount, posts } = await open(page, "only_admin");
  await assign(page, panel, "Bo");
  const self = panel.getByTestId("self-approve");
  await expect(self).toBeVisible();
  await amount.fill("60");
  await expect(self).toHaveCount(0);
  await assign(page, panel, "Bo");
  await expect(self).toBeVisible();
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: /^Nearby drivers for / }).first().click();
  await amount.fill("50");
  await expect(self).toHaveCount(0);
  expect(posts.map((post) => post.path)).toEqual(["assign", "assign"]);
});

test("the only admin: after a refused offer the Add money button asks for its own code and sends its own call", async ({ page }) => {
  const { panel, posts } = await open(page, "only_admin");
  await assign(page, panel, "Bo");
  const box = panel.getByTestId("driver-bonus-box");
  await expect(box.getByTestId("self-approve")).toBeVisible();
  await box.getByRole("button", { name: "Add money" }).click();
  if (await page.locator(".modal.open").count()) await confirm(page);
  await expect.poll(() => posts.length).toBe(2);
  const self = box.getByTestId("self-approve");
  await self.getByLabel("Reason").fill("Long pickup");
  await self.getByLabel("Your two-step code (only admin)").fill("654321");
  await self.getByRole("button", { name: "Approve it myself" }).click();
  await expect.poll(() => posts.map((post) => post.path)).toEqual(["assign", "driver-bonus", "driver-bonus"]);
});

test("Priority chosen with a bonus that waits is not shown as set; with a bonus that went through it is", async ({ page }) => {
  const { panel, posts, state, amount } = await open(page, "waits");
  await assign(page, panel, "Bo");
  await expect(panel.getByText(`Exclusive offer sent to Bo. ${WAITS}`)).toBeVisible();
  expect(posts[0]!.body.priority).toBe(true);
  await expect(panel.getByRole("region", { name: "Offers sent" })).toContainText("D1002");
  await expect(panel.getByTestId("driver-bonus-now")).toBeVisible();
  await expect(panel.locator(".as-priority")).toHaveCount(0);
  state.mode = "under";
  await amount.fill("50");
  await assign(page, panel, "Bo");
  await expect(panel.getByTestId("driver-bonus-now").locator(".as-priority")).toBeVisible();
});
