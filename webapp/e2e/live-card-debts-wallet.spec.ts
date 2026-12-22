import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.228 (contract.json#debtWallet.admin / disputed; P3 step 7): Payments › Failed and retries on a server that sends
 * the card debts' tries: tries n of max, stop reason, the tries list, negative balances; Pause (disputed) with a reason
 * sends one Idempotency-Key, the same key on its retry after an error. A role without finance.edit sees no Pause.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const EDITOR = { admin: { ...ADMIN, permissions: [...ADMIN.permissions, "finance.edit"] } };
const DEBT = {
  tripId: "T2280", riderId: "R1", amount: SEK(18000), status: "next_payment", retries: 0, nextRetryAt: null, createdAt: "2026-12-10T08:00:00Z", paidAt: null,
  maxTries: 8, stopReason: "max_tries", disputedReason: null, lastTryAt: "2026-12-15T08:00:00Z", shownBalance: SEK(-13000),
  tries: [
    { n: 1, kind: "daily", result: "declined", declineCode: "insufficient_funds", adviceCode: null, paymentMethodLast4: "4242", at: "2026-12-11T08:00:00Z" },
    { n: 2, kind: "daily", result: "declined", declineCode: "insufficient_funds", adviceCode: "try_again_later", paymentMethodLast4: "4242", at: "2026-12-12T08:00:00Z" },
  ],
};
const NEGATIVE = { riderId: "R1", currency: "SEK", realBalance: SEK(5000), cardDebt: SEK(18000), disputed: SEK(0), shownBalance: SEK(-13000), oldestAt: "2026-12-10T08:00:00Z" };

async function cardMoney(page: Page) {
  await page.route("**/api/v1/admin/payments/card", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    return json(route, 200, { debts: [DEBT], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: [], negativeBalances: [NEGATIVE] });
  });
}

test("the debts with tries and negative balances; Pause sends one key, the same on its retry", async ({ page }) => {
  await fakeTripServer(page, EDITOR);
  await cardMoney(page);
  const sent: { body: unknown; key: string | undefined }[] = [];
  await page.route("**/api/v1/admin/payments/card-debts/*/dispute", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    sent.push({ body: route.request().postDataJSON(), key: route.request().headers()["idempotency-key"] });
    if (sent.length === 1) return json(route, 409, { code: "conflict", message: "card job running", requestId: "r-409", retryable: true, reason: "card_job_running" });
    return json(route, 200, { ...DEBT, status: "disputed", disputedReason: "Rider says the ride was cancelled" });
  });
  await signIn(page);
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  const row = page.getByTestId("card-debt");
  await expect(row).toContainText("T2280");
  await expect(row).toContainText("2 of 8");
  await expect(row).toContainText("Max tries used");
  await expect(row).toContainText("Waiting: next ride or Pay now");
  await row.getByRole("button", { name: "Tries" }).click();
  await expect(page.getByTestId("card-debt-tries")).toContainText("insufficient_funds · try_again_later");
  await expect(page.getByTestId("card-debt-tries")).toContainText("•••• 4242");
  await expect(page.getByTestId("card-negative-balance")).toContainText("R1");
  await row.getByRole("button", { name: "Pause (disputed)" }).click();
  const dialog = page.getByTestId("card-debt-dispute");
  await dialog.getByLabel("Why? (3 to 500 characters)").fill("  Rider says the ride was cancelled ");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("card-debts")).toContainText("A payment is being made right now. Try again in a moment.");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("card-debts")).toContainText("Debt paused.");
  expect(sent.map((s) => s.body)).toEqual([{ disputed: true, reason: "Rider says the ride was cancelled" }, { disputed: true, reason: "Rider says the ride was cancelled" }]);
  expect(sent[0]!.key).toBeTruthy();
  expect(sent[1]!.key).toBe(sent[0]!.key);
});

test("a role without finance.edit sees the debts but no Pause", async ({ page }) => {
  await fakeTripServer(page);
  await cardMoney(page);
  await signIn(page);
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  await expect(page.getByTestId("card-debt")).toContainText("2 of 8");
  await expect(page.getByRole("button", { name: "Pause (disputed)" })).toHaveCount(0);
});

test("what Movera wrote off: two lines, each currency apart; nothing when the server sends none", async ({ page }) => {
  await fakeTripServer(page);
  let writtenOff: unknown = [
    { currency: "EUR", reason: "under_minimum", count: 1, amount: { amountMinor: 35, currency: "EUR" } },
    { currency: "SEK", reason: "erased_rider", count: 2, amount: SEK(24200) },
    { currency: "SEK", reason: "under_minimum", count: 3, amount: SEK(60) },
  ];
  await page.route("**/api/v1/admin/payments/card", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    return json(route, 200, { debts: [DEBT], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: [], negativeBalances: [], ...(writtenOff ? { writtenOff } : {}) });
  });
  await signIn(page);
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Card money" }).click();
  const lines = page.getByTestId("card-written-off");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toHaveText(/^Written off, under the smallest card charge: .*0[.,]35.* \(debts: 1\) · .*0[.,]60.* \(debts: 3\)$/);
  await expect(lines.nth(1)).toHaveText(/^Written off, rider erased: .*242.* \(debts: 2\)$/);
  writtenOff = null;
  await page.reload();
  await page.getByRole("tab", { name: "Card money" }).click();
  await expect(page.getByTestId("card-debt")).toContainText("T2280");
  await expect(page.getByTestId("card-written-off")).toHaveCount(0);
});

for (const width of [1280, 1440, 390]) {
  test(`the Card debts table scrolls inside its own box; the page never goes sideways (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fakeTripServer(page, EDITOR);
    // The longest status line: written off by the system, under the smallest card charge.
    const small = { ...DEBT, tripId: "T2191", amount: SEK(20), status: "written_off", stopReason: null, writtenOffAt: "2026-12-22T03:00:00Z", writtenOffBy: "system:under_minimum" };
    await page.route("**/api/v1/admin/payments/card", (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      return json(route, 200, { debts: [DEBT, small], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: [], negativeBalances: [] });
    });
    await signIn(page);
    await page.goto("/payments");
    await page.getByRole("tab", { name: "Card money" }).click();
    const box = page.getByTestId("card-debts");
    await expect(box).toContainText("By the system (under the smallest card charge)");
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    // The table stays inside the box, and its last column can be reached by scrolling there.
    const scroller = box.getByTestId("card-debts-scroll");
    const [inner, outer] = [(await scroller.boundingBox())!, (await box.boundingBox())!];
    expect(inner.x).toBeGreaterThanOrEqual(outer.x);
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    const pause = box.getByRole("button", { name: "Pause (disputed)" });
    await pause.scrollIntoViewIfNeeded();
    const button = (await pause.boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(outer.x + outer.width);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
  });
}
