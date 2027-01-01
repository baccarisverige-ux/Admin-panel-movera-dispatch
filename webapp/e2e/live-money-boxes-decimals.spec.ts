import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * The money boxes outside Pricing and Dispatch rules, on live: an amount with more decimals than its currency has
 * ("1,500" or "1.500" in kronor) is never sent as 1.50. What counts is the body sent to the server.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const WRONG = "Enter a number like 12.5, without spaces or thousands separators.";

type Answer = (path: string, method: string, body: unknown) => unknown;
/** Opens the page with its own answers on top of the fake server; every write is kept. */
async function open(page: Page, path: string, permissions: string[], answer: Answer, extra: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: [...ADMIN.permissions, ...permissions] }, ...extra } as never);
  await fakeSettings(page);
  const sent: string[] = [];
  await page.route(`${API}/api/v1/admin/**`, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const at = new URL(request.url()).pathname.replace("/api/v1", "");
    const body = request.method() === "GET" ? null : (request.postDataJSON() as unknown);
    const found = answer(at, request.method(), body);
    if (found === undefined) return route.fallback();
    if (request.method() !== "GET") sent.push(`${request.method()} ${at} ${JSON.stringify(body)}`);
    return json(route, 200, found);
  });
  await signIn(page, "Dashboard");
  await page.goto(path);
  return sent;
}
/** Key by key, as a person types. */
async function type(box: Locator, text: string) {
  await box.click();
  await box.fill("");
  await box.pressSequentially(text);
}
/** Presses when the page lets him. */
const press = (button: Locator) => button.click({ timeout: 2_000 }).then(() => true, () => false);
async function confirm(page: Page, name: string | RegExp = "Confirm") {
  const modal = page.locator(".modal.open").last();
  const button = modal.getByRole("button", { name });
  if (!(await button.waitFor({ timeout: 2_000 }).then(() => true, () => false))) return;
  const reason = modal.getByLabel("Reason", { exact: true });
  if (await reason.count()) {
    if ((await reason.evaluate((node) => node.tagName)) === "SELECT") await reason.selectOption({ index: 1 });
    else await reason.fill("Checked by hand");
  }
  const typed = modal.getByLabel(/^Type .+ to confirm$/);
  if (await typed.count()) await typed.fill("R501");
  await press(button);
}

for (const [text, minor] of [["1,500", null], ["1.500", null], ["37,50", 3750]] as const) {
  const what = minor === null ? "is not sent" : "is sent as typed";
  test(`payout: money added to a driver's payout, "${text}" ${what}`, async ({ page }) => {
    const sent = await open(page, "/drivers/D1001", ["finance.read", "finance.edit"], (path, method, body) =>
      path.endsWith("/payout-adjustments") ? (method === "GET" ? { items: [] } : { adjustmentId: "a1", type: "bonus", label: "x", amount: (body as { amount: unknown }).amount, createdAt: "2026-12-15T10:00:00Z", payoutId: null })
        : path === "/admin/payouts" ? { items: [], nextCursor: null } : undefined);
    const form = page.getByTestId("driver-payouts").getByTestId("payout-adjust-form");
    await type(form.getByLabel("Amount"), text);
    await form.getByLabel("Type").selectOption("bonus");
    await form.getByLabel("Reason").fill("Weekend bonus");
    if (await press(form.getByRole("button", { name: "Save" }))) await confirm(page, "Save");
    if (minor === null) expect(sent).toEqual([]);
    else await expect.poll(() => sent.join()).toContain(JSON.stringify(SEK(minor)));
  });

  test(`wallet: money given to a rider, "${text}" ${what}`, async ({ page }) => {
    const sent = await open(page, "/riders/R501?tab=wallet", ["finance.read", "finance.edit"], (path, method) => (path.endsWith("/wallet-credit") && method === "POST" ? {} : undefined));
    const box = page.getByTestId("live-wallet-credit");
    await type(box.getByLabel("Wallet amount"), text);
    if (await press(box.getByRole("button", { name: "Add money to wallet" }))) await confirm(page);
    if (minor === null) expect(sent).toEqual([]);
    else await expect.poll(() => sent.join()).toContain(JSON.stringify(SEK(minor)));
  });

  test(`second approver: the maximum in SEK, "${text}" ${what}`, async ({ page }) => {
    const setting = { on: true, maxMinor: { SEK: 200000, EUR: 18000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000 } } };
    const sent = await open(page, "/payments?tab=rules", ["finance.read", "finance.edit", "approval.decide", "payments.refund"], (path) => (path === "/admin/payments/second-approval" ? setting : path === "/admin/approvals" ? { items: [] } : undefined));
    const card = page.getByTestId("second-approval-setting");
    await type(card.getByLabel("Maximum in SEK"), text);
    await card.getByLabel("Reason").fill("New maximum");
    await card.getByLabel("Your 6-digit code").fill("123456");
    await press(card.getByRole("button", { name: "Save" }));
    if (minor === null) {
      await page.waitForTimeout(500);
      expect(sent).toEqual([]);
      await expect(card).toContainText(WRONG);
    } else await expect.poll(() => sent.join()).toContain(`"SEK":${minor}`);
  });
}

async function group(page: Page, text: string) {
  const sent = await open(page, "/riders/promotions?tab=groups", ["settings.read", "settings.publish", "riders.promotions", "riders.promotions.start"], (path) =>
    path === "/admin/rider-groups/preview" ? { matches: 0 } : path === "/admin/rider-groups/settings" ? { version: 1, nightlyRecountOn: false } : path === "/admin/rider-groups" ? { items: [], groups: [], nextCursor: null } : undefined);
  await page.locator('[data-command="admin.server.riderGroupCreate"]').first().click();
  const form = page.getByTestId("group-form");
  await form.getByLabel("Group name").fill("Big spenders");
  await form.getByTestId("add-rule").click();
  await form.locator('[data-filter="money_spent"]').click();
  await type(form.getByLabel("Amount"), text);
  await press(form.getByRole("button", { name: "Save", exact: true }));
  return { form, sent, saved: () => sent.filter((call) => !call.includes("/preview")) };
}
test("rider group: a money rule typed as \"1,500\" is neither saved nor counted as 1.50", async ({ page }) => {
  const { form, sent, saved } = await group(page, "1,500");
  await expect(form).toContainText("A rule is not complete. Check its value.");
  // The count of matching riders is asked 700 ms after the last key.
  await page.waitForTimeout(1_200);
  expect(saved()).toEqual([]);
  expect(sent.filter((call) => call.includes('"value":150,'))).toEqual([]);
});
test("rider group: a money rule typed as \"37,50\" is saved as typed", async ({ page }) => {
  const { saved } = await group(page, "37,50");
  await expect.poll(() => saved().join()).toContain('"value":3750,');
});

const PROMOTION = {
  promotionId: "P1", country: "SE", zoneIds: [], currency: "SEK", timeZone: "Europe/Stockholm", names: { sv: "Vår", en: "Spring", fr: "Printemps" }, texts: { sv: "x", en: "x", fr: "x" },
  audience: "picked", groupId: null, pickedRiderIds: ["R501"], percentOff: 15, cap: SEK(3000), minFare: SEK(2000), categoryIds: ["economy"], ridesPerRider: 1, budget: SEK(1_000_000), budgetUsed: SEK(0), paid: SEK(0), held: SEK(0),
  maxRiders: null, minDistanceMeters: 1000, startsLocal: "2027-03-01T00:00", endsLocal: "2027-04-01T00:00", startsAt: "2027-02-28T23:00:00Z", endsAt: "2027-03-31T22:00:00Z", look: { bandColour: "#3525cd", tagColour: "#3525cd" },
  showOnHome: false, designs: [], cardId: "C1", card: null, pausedReason: null, version: 3, createdBy: "A1", createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z",
};
const PROMO = ["settings.read", "settings.publish", "riders.promotions", "riders.promotions.start"];
/** The page clock stands still, so the promotion's dates stay right on every day this runs. */
async function promotion(page: Page, status: string, button: string) {
  await page.clock.setFixedTime(new Date(status === "draft" ? "2027-01-04T09:00:00Z" : "2027-03-04T09:00:00Z"));
  const sent = await open(page, "/riders/promotions", PROMO, (path, method) =>
    path === "/admin/promotions" ? { promotions: [{ ...PROMOTION, status }], nextCursor: null } : path.endsWith("/held-riders") ? { riders: [] } : method === "PUT" ? { ...PROMOTION, status } : undefined);
  await page.getByTestId("promotions-tab").getByRole("button", { name: button }).click();
  return sent;
}
const step = (page: Page, name: string) => page.locator(".pf-step").filter({ hasText: name }).click();

for (const [label, at, field] of [["Max discount per ride (required)", "Discount", "capMinor"], ["Min fare", "Discount", "minFareMinor"], ["Total budget", "Limits", "budgetMinor"]] as const) {
  test(`promotion form: ${label} typed as "1.500" is refused and not saved`, async ({ page }) => {
    const sent = await promotion(page, "draft", "Edit");
    await step(page, at);
    await type(page.getByLabel(label), "1.500");
    await press(page.getByRole("button", { name: "Save draft" }));
    await page.waitForTimeout(500);
    expect(sent).toEqual([]);
    await expect(page.locator(".pf-field").filter({ hasText: label }).getByRole("alert")).toHaveText(WRONG);
  });
  test(`promotion form: ${label} refused, then another step: the amount from before is saved`, async ({ page }) => {
    const sent = await promotion(page, "draft", "Edit");
    await step(page, at);
    await type(page.getByLabel(label), "1.500");
    await step(page, "Dates");
    await press(page.getByRole("button", { name: "Save draft" }));
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).not.toContain(`"${field}":150,`);
    expect(sent[0]).toContain(`"${field}":${{ capMinor: 3000, minFareMinor: 2000, budgetMinor: 1_000_000 }[field]}`);
  });
  test(`promotion form: ${label} typed as "37.50" is saved as typed`, async ({ page }) => {
    const sent = await promotion(page, "draft", "Edit");
    await step(page, at);
    await type(page.getByLabel(label), "37.50");
    await press(page.getByRole("button", { name: "Save draft" }));
    await expect.poll(() => sent.join()).toContain(`"${field}":3750`);
  });
}

for (const [text, minor] of [["1.500", null], ["37.50", 3750]] as const) {
  const what = minor === null ? "is not sent" : "is sent as typed";
  test(`promotion budget, "${text}" ${what}`, async ({ page }) => {
    const sent = await promotion(page, "running", "Change budget");
    const dialog = page.getByTestId("promotion-dialog");
    await type(dialog.getByLabel("New budget (SEK)"), text);
    await press(dialog.getByRole("button", { name: "Save the budget" }));
    if (minor !== null) return void (await expect.poll(() => sent.join()).toContain(`"budgetMinor":${minor}`));
    await page.waitForTimeout(500);
    expect(sent).toEqual([]);
    await expect(dialog.getByRole("alert")).toHaveText(WRONG);
  });

  test(`money for the driver on one trip, "${text}" ${what}`, async ({ page }) => {
    const trip = { ...ACTIVE_TRIP, tripId: "T2003", status: "searching", version: 2, driverId: undefined, driver: undefined, acceptedAt: undefined, riderId: "R501" };
    const sent = await open(page, "/trips/T2003", ["settings.read", "dispatch.edit", "trips.intervene", "finance.read", "finance.edit"], (path, method) => {
      if (path.endsWith("/nearby-drivers")) return { scope: "zone", items: [] };
      if (path.endsWith("/trips/T2003") && method === "GET") return trip;
      if (path.endsWith("/trips/T2003/offers")) return { items: [], nextCursor: null };
      return path.endsWith("/driver-bonus") ? trip : undefined;
    }, { trips: [structuredClone(trip)] });
    await page.getByRole("button", { name: /^Nearby drivers for / }).first().click();
    const box = page.getByTestId("assign-panel").getByTestId("driver-bonus-box");
    await type(box.getByLabel("Money for the driver"), text);
    if (await press(box.locator('[data-command="admin.trip.driverBonus"]'))) await confirm(page);
    if (minor !== null) return void (await expect.poll(() => sent.join()).toContain(JSON.stringify(SEK(minor))));
    await page.waitForTimeout(500);
    expect(sent).toEqual([]);
    await expect(box).toContainText("Too many decimals for this currency.");
  });
}

test("guard: a zone's page on live has no fee box", async ({ page }) => {
  await open(page, "/zones/Z002?tab=prices", ["zones.read", "zones.edit", "settings.read"], () => undefined);
  await expect(page.getByRole("tablist", { name: "Zone sections" }).getByRole("tab")).toHaveText(["Shape"]);
  for (const label of ["Zone fee", "Airport fee", "Queue fee"]) await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
});
