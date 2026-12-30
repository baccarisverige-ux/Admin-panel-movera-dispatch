import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, PAYOUT_ABOVE_ZERO, fakeTripServer, signIn } from "./live-fake";

/**
 * Fable security H1, admin part (contract.json#cardPayments.transferRefused, openapi PayoutPaidCommand.reason): a payout
 * whose Connect transfer Stripe refused is closed by Mark as paid with a required reason (5-500 characters, how it was
 * paid). Without reason the server answers 400 reason_required; a payout not refused stays 409 paid_by_card_transfer.
 * Every other payout's Mark as paid still sends {}.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
/** PY1 above 0: Mark as paid stands only there (contract.json#priceDisplay.payoutSummary.markPaidBelowZero). */
/** A new list per test: the faked server keeps the array it is given, and Mark as paid changes it. */
const h1Admin = () => ({ admin: { ...ADMIN, permissions: [...ADMIN.permissions, "finance.edit"] }, payouts: [{ ...PAYOUT_ABOVE_ZERO }] });
const REFUSED_ALERT = { alertKey: "transfer_refused:card_payout:PY1", zoneId: "Z001", tripId: null, driverId: "D1001", title: "Transfer refused", detail: "account_closed", createdAt: "2026-12-15T09:00:00Z", closedAt: null };

async function cardMoney(page: Page, alerts: unknown[]) {
  const reads = { count: 0 };
  await page.route("**/api/v1/admin/payments/card", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    reads.count += 1;
    return json(route, 200, { debts: [], disputes: [], heldShares: [], transfers: [], accounts: [], alerts });
  });
  return reads;
}
/** The server's Mark as paid: refused = needs reason, else paid by card transfer (409) or plain paid. */
async function paidRoute(page: Page, mode: "refused" | "card" | "plain") {
  const bodies: unknown[] = [];
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = (route.request().postDataJSON() ?? {}) as { reason?: string };
    bodies.push(body);
    if (mode === "card") return json(route, 409, { code: "invalid_transition", message: "Paid by the card transfer.", requestId: "r-409", retryable: false, reason: "paid_by_card_transfer" });
    if (mode === "refused" && !body.reason) return json(route, 400, { code: "invalid_request", message: "reason required", requestId: "r-400", retryable: false, reason: "reason_required" });
    return route.fallback();
  });
  return bodies;
}

test("a refused transfer whose alert is known: the reason field is there at once and Mark as paid sends it", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  await cardMoney(page, [REFUSED_ALERT]);
  const bodies = await paidRoute(page, "refused");
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  const reason = detail.getByLabel("Why mark it paid? (how it was paid)");
  await expect(reason).toBeVisible();
  const mark = detail.getByRole("button", { name: "Mark as paid" });
  await expect(mark).toBeDisabled();
  await reason.fill("Swis");
  await expect(mark).toBeDisabled();
  await reason.fill("Paid by Swish on 15 Dec");
  await mark.click();
  await expect.poll(() => bodies).toEqual([{ reason: "Paid by Swish on 15 Dec" }]);
  await expect(page.getByTestId("live-payout-list")).toContainText("Paid");
});

test("no alert known: 400 reason_required opens the reason field; the second try sends the reason", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  const bodies = await paidRoute(page, "refused");
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  await expect(detail.getByLabel("Why mark it paid? (how it was paid)")).toHaveCount(0);
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect(detail.getByTestId("payout-paid-error")).toContainText("Stripe refused this payout's transfer. Write how it was paid to mark it paid.");
  await detail.getByLabel("Why mark it paid? (how it was paid)").fill("Bank transfer, ref 4411");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect.poll(() => bodies).toEqual([{}, { reason: "Bank transfer, ref 4411" }]);
});

test("a payout not refused: Mark as paid sends {} and 409 paid_by_card_transfer reads in the admin's words", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  const bodies = await paidRoute(page, "card");
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect(detail.getByTestId("payout-paid-error")).toContainText("This payout is paid by card transfer and cannot be marked paid by hand.");
  await expect(detail.getByLabel("Why mark it paid? (how it was paid)")).toHaveCount(0);
  expect(bodies).toEqual([{}]);
});

test("the card alert names the refused payout and opens it", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  await cardMoney(page, [REFUSED_ALERT]);
  await signIn(page);
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  const row = page.getByTestId("card-alert");
  await expect(row).toContainText("Stripe refused the transfer to the driver: payout PY1");
  await row.getByTestId("card-alert-payout").click();
  await expect(page).toHaveURL(/\/payouts\?payout=PY1/);
  await expect(page.getByTestId("live-payout-detail")).toContainText("Anna Berg");
  await expect(page.getByTestId("live-payout-detail").getByLabel("Why mark it paid? (how it was paid)")).toBeVisible();
});

test("re-check: 409 card_job_running keeps the typed reason; the next press closes it and the re-read alert list no longer asks", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  const alerts: unknown[] = [REFUSED_ALERT];
  const reads = await cardMoney(page, alerts);
  const bodies: unknown[] = [];
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    bodies.push(route.request().postDataJSON());
    if (bodies.length === 1) return json(route, 409, { code: "conflict", message: "card job running", requestId: "r-409j", retryable: true, reason: "card_job_running" });
    alerts.length = 0; // the server closes the transfer_refused alert (solved)
    return route.fallback();
  });
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  const reason = detail.getByLabel("Why mark it paid? (how it was paid)");
  await expect(detail.getByTestId("payout-paid-reason-help")).toContainText("the full payout amount counts as paid");
  await reason.fill("Paid by Swish on 15 Dec");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect(detail.getByTestId("payout-paid-error")).toContainText("Card payouts are being sent right now. Try again in a minute.");
  await expect(reason).toHaveValue("Paid by Swish on 15 Dec");
  const before = reads.count;
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect.poll(() => bodies).toEqual([{ reason: "Paid by Swish on 15 Dec" }, { reason: "Paid by Swish on 15 Dec" }]);
  await expect.poll(() => reads.count).toBeGreaterThan(before);
  await expect(page.getByTestId("live-payout-list")).toContainText("Paid");
  await expect(detail.getByLabel("Why mark it paid? (how it was paid)")).toHaveCount(0);
});

/** Fleet stop (server #444): the driver left a fleet with money earned there; the admin paid the fleet outside Movera. */
const LEFT_FLEET = { reason: "left company Söder Taxi AB with money earned there", at: "2026-12-22T09:00:00Z" };
for (const [mode, sends] of [["plain", "marks it paid"], ["card", "today's server still refuses an active Stripe account, in the admin's words"]] as const) {
  test(`a paused driver who left a fleet: the reason field is there at once, says nothing of Stripe, and ${sends}`, async ({ page }) => {
    const state = await fakeTripServer(page, h1Admin());
    const bodies = await paidRoute(page, mode);
    const index = state.drivers.findIndex((driver) => driver.driverId === "D1001");
    state.drivers[index] = { ...state.drivers[index]!, payoutHold: LEFT_FLEET } as never;
    await signIn(page);
    await page.goto("/payouts");
    const detail = page.getByTestId("live-payout-detail");
    const reason = detail.getByLabel("Why mark it paid? (how it was paid)");
    await expect(reason).toBeVisible();
    await expect(detail.getByTestId("payout-paid-reason-fleet")).toContainText("This driver is no longer in the fleet Söder Taxi AB and has money earned there. If you paid the fleet outside Movera, write how.");
    await expect(detail).not.toContainText("Stripe refused");
    const mark = detail.getByRole("button", { name: "Mark as paid" });
    await expect(mark).toBeDisabled();
    await reason.fill("Paid the fleet by bank on 22 Dec");
    await mark.click();
    await expect.poll(() => bodies).toEqual([{ reason: "Paid the fleet by bank on 22 Dec" }]);
    if (mode === "plain") await expect(page.getByTestId("live-payout-list")).toContainText("Paid");
    else {
      await expect(detail.getByTestId("payout-paid-error")).toBeVisible();
      await expect(reason).toHaveValue("Paid the fleet by bank on 22 Dec");
    }
  });
}

test("fleet money of a driver this page did not read: the server says company, and nothing speaks of Stripe", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  const bodies: unknown[] = [];
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = (route.request().postDataJSON() ?? {}) as { reason?: string };
    bodies.push(body);
    return body.reason ? route.fallback() : json(route, 400, { code: "invalid_request", message: "reason required", requestId: "r-400", retryable: false, reason: "reason_required", details: ["company"] });
  });
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect(detail.getByTestId("payout-paid-error")).toHaveText("Write how the fleet was paid to mark it paid.");
  await expect(detail).not.toContainText("Stripe refused");
  await detail.getByLabel("Why mark it paid? (how it was paid)").fill("Paid the fleet by bank on 22 Dec");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect.poll(() => bodies).toEqual([{}, { reason: "Paid the fleet by bank on 22 Dec" }]);
});

test("a claimed payout Stripe does not have: the server says not_sent, and the page asks how it was paid without saying Stripe refused", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  const bodies: unknown[] = [];
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = (route.request().postDataJSON() ?? {}) as { reason?: string };
    bodies.push(body);
    return body.reason ? route.fallback() : json(route, 400, { code: "invalid_request", message: "reason required", requestId: "r-400", retryable: false, reason: "reason_required", details: ["not_sent"] });
  });
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect(detail.getByTestId("payout-paid-error")).toHaveText("Stripe has no transfer for this payout. Write how it was paid to mark it paid.");
  await expect(detail).not.toContainText("Stripe refused");
  await detail.getByLabel("Why mark it paid? (how it was paid)").fill("Paid by bank on 25 Dec");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect.poll(() => bodies).toEqual([{}, { reason: "Paid by bank on 25 Dec" }]);
});

test("Create payout says the period the server used, and its two fleet refusals read in the admin's words", async ({ page }) => {
  await fakeTripServer(page, h1Admin());
  let refuse: string | null = null;
  await page.route("**/api/v1/admin/payouts", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    if (refuse) return json(route, 409, { code: "invalid_transition", message: "Server English.", requestId: "r-409", retryable: false, reason: refuse });
    return json(route, 201, { payoutId: "PY9", driverId: "D1001", status: "pending", periodStart: "2026-10-19T22:00:00Z", periodEnd: "2026-10-21T12:35:00Z", amount: { amountMinor: 10000, currency: "SEK" }, lines: [], tripCount: 1, source: "manual" });
  });
  await signIn(page);
  await page.goto("/payouts");
  const box = page.getByTestId("live-payout-create");
  await box.getByLabel("Payout driver").selectOption("D1001");
  await box.getByLabel("First day").fill("2026-10-20");
  await box.getByLabel("Up to (not included)").fill("2026-10-24");
  const create = box.getByRole("button", { name: "Create payout" });
  await create.click();
  await expect(page.getByText(/Payout created for .*21 Oct.*\d\d:35/)).toBeVisible();
  for (const [reason, words] of [["nothing_for_company", "Nothing in this period was earned in the fleet: it was earned before the driver joined or after the driver left. It is the driver's own money and is paid when the pause is released."], ["holds_own_money", "This payout also holds money the driver earned outside the fleet, before joining or after leaving. That part is the driver's own, so the payout cannot be closed as paid to the fleet."]] as const) {
    refuse = reason;
    await create.click();
    await expect(page.getByText(words)).toBeVisible();
    await expect(page.getByText("Server English.")).toHaveCount(0);
  }
});
