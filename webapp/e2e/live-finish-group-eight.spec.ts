import { expect, test, type Page } from "@playwright/test";
import { ADMIN, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn, type TripState } from "./live-fake";

/**
 * Driver group 8 "Finish & cash" (contract v0.18.10 §36, Rules decisions/driver-g8.md, admin-fake-by-group.md G8), the
 * admin parts on live against a faked server — every action is a real server call, never a local save:
 * - Trip page: who gets what from TripProjection.moneySplit (an earlier unpaid fee on its own line, never Movera's),
 *   ended early, Give money back (with "take it from the driver's share"), Change the driver's pay (reason), Resend receipt.
 * - Payments: no "demo ledger" on live; tabs without a server source say so plainly; v0.18.223 M8: Failed, Disputes and
 *   Card money show the server's card money (GET /admin/payments/card) with the card-alert Close.
 */

const G8_ADMIN = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit", "trips.intervene", "payments.refund", "finance.read", "finance.edit"] };
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

const FINISHED = {
  ...COMPLETED_TRIP,
  tripId: "T2008",
  paymentMethod: "cash",
  fare: SEK(31800),
  fareLines: [{ code: "base", amount: SEK(7800) }, { code: "outstanding_fee", amount: SEK(24000) }],
  driverEarnings: SEK(6005),
  commission: SEK(1795),
  driverTotal: SEK(6365),
  earningsBreakdown: [{ code: "trip", amount: SEK(6005) }, { code: "pickup_pay", amount: SEK(360) }],
  debtCollected: SEK(24000),
  moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(24000), refunded: SEK(0) },
  moveraKeepsNow: SEK(1435),
  finish: { endedEarly: true, endedBy: "rider", reasonCode: "plans_changed", total: SEK(31800), cashToCollect: SEK(31800), ratingAllowed: false },
};

async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: G8_ADMIN, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto(path);
  return state;
}
const posted = (state: TripState, suffix: string) => state.calls.find((call) => call.method === "POST" && call.path.endsWith(suffix));

test("trip page: who gets what from the server, the old fee on its own line, ended early", async ({ page }) => {
  await open(page, "/trips/T2008");
  const box = page.getByTestId("trip-who-gets-what");
  await expect(box).toContainText("Driver gets");
  await expect(page.getByTestId("trip-debt-line")).toContainText("Earlier unpaid fee");
  await expect(page.getByTestId("trip-ended-early")).toContainText("The rider ended the trip early.");
  await expect(page.getByText("Not connected yet.")).toHaveCount(0);
});

test("trip page (v0.18.223 M8): a card ride shows its card state from the trip read and from the receipt", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const card = { state: "captured", hold: SEK(38160), captured: SEK(31800), availableOn: "2026-12-21T00:00:00Z", refundQueued: SEK(2000), refundSent: SEK(0), refundRefused: SEK(0), debt: null, openDisputes: 1 };
  await fakeTripServer(page, { admin: G8_ADMIN, trips: [{ ...structuredClone(FINISHED), paymentMethod: "card", paymentStatus: "captured", cardPayment: card }] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  const receipts: string[] = [];
  await page.route("**/admin/trips/T2008/receipt", (route) => {
    receipts.push(route.request().method());
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: JSON.stringify({ tripId: "T2008", cardPayment: { ...card, refundQueued: SEK(0), refundSent: SEK(2000) } }) });
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const trip = page.getByTestId("trip-card-payment");
  await expect(trip).toContainText("Paid by card");
  await expect(trip).toContainText("Card refund waiting to be sent");
  await expect(trip).not.toContainText("Card refund sent");
  await expect(trip).toContainText("Open disputes");
  const receipt = page.getByTestId("receipt-card-payment");
  await expect(receipt).toContainText("Card refund sent");
  expect(receipts).toContain("GET");
});

for (const [language, paidWords, openWords] of [
  ["en", "Paid by card", "Not paid yet (card)"],
  ["sv", "Betalt med kort", "Inte betalt än (kort)"],
  ["fr", "Payé par carte", "Pas encore payé (carte)"],
] as const) {
  test(`trip page: what the card paid and what is still open, from the receipt (${language})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const card = { state: "debt", hold: SEK(20000), captured: SEK(20000), availableOn: null, refundQueued: SEK(0), refundSent: SEK(0), refundRefused: SEK(0), debt: { amount: SEK(11800), status: "open" }, openDisputes: 0 };
    await fakeTripServer(page, { admin: { ...G8_ADMIN, language } as never, trips: [{ ...structuredClone(FINISHED), paymentMethod: "card", paymentStatus: "captured", cardPayment: card }] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
    await fakeSettings(page);
    let amounts: Record<string, unknown> = { cardPaid: SEK(20000), cardOpen: SEK(11800) };
    await page.route("**/admin/trips/T2008/receipt", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: JSON.stringify({ tripId: "T2008", cardPayment: card, ...amounts }) }));
    await page.goto("/");
    await page.locator('input[type="email"]').fill("owner@movera.se");
    await page.locator('input[type="password"]').fill("correct-horse");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await page.goto("/trips/T2008");
    const box = page.getByTestId("trip-who-gets-what");
    await expect(box.getByTestId("trip-card-paid")).toHaveText(new RegExp(`^${paidWords}\\s?: .*200`));
    await expect(box.getByTestId("trip-card-open")).toContainText(openWords);
    await expect(box.getByTestId("trip-card-open")).toContainText("118");
    await expect(box.getByTestId("trip-card-open")).toHaveClass(/dx-warn/);
    await expect(box.locator("li").first()).toContainText("318");
    if (language !== "en") return;
    // Nothing taken yet: only what is open. All paid: only what was paid. An older server sends neither: no line.
    for (const [sent, paid, open] of [[{ cardPaid: SEK(0), cardOpen: SEK(31800) }, 0, 1], [{ cardPaid: SEK(31800) }, 1, 0], [{}, 0, 0]] as const) {
      amounts = sent;
      await page.reload();
      await expect(page.getByTestId("receipt-card-payment")).toBeVisible();
      await expect(box.getByTestId("trip-card-paid")).toHaveCount(paid);
      await expect(box.getByTestId("trip-card-open")).toHaveCount(open);
    }
  });
}

test("trip page: give money back from the driver's share, change pay with a reason, resend the receipt — each a server call", async ({ page }) => {
  const state = await open(page, "/trips/T2008");
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill("20");
  await money.getByLabel("Why", { exact: true }).fill("Detour");
  // v0.18.226 P1 step 5 (finish.refund.reasons): "take from the driver" is now the reason "Driver's fault".
  await money.getByLabel("Driver's fault").check();
  await expect(money.getByTestId("refund-driver-notice")).toBeVisible();
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect.poll(() => posted(state, "/refund")?.body).toMatchObject({ amount: { amountMinor: 2000, currency: "SEK" }, reason: "Detour", reasonCode: "driver_fault" });
  await money.getByLabel("Driver pay change").fill("-15");
  await money.getByLabel("Reason for the pay change").fill("Wrong waiting");
  await money.getByRole("button", { name: "Change pay" }).click();
  await expect.poll(() => posted(state, "/driver-pay")?.body).toMatchObject({ expectedVersion: expect.any(Number), change: { amountMinor: -1500, currency: "SEK" }, reason: "Wrong waiting" });
  await expect(money.getByRole("status")).toContainText("Driver pay changed.");
  await money.getByLabel("Reason for resending").fill("Rider asked");
  await money.getByRole("button", { name: "Resend receipt" }).click();
  await expect.poll(() => posted(state, "/receipt/resend")?.body).toMatchObject({ reason: "Rider asked" });
  await expect(money.getByRole("status")).toContainText("Receipt sent again");
});

test("payments on live: no demo ledger; failed, disputes and card money are the server's card money (v0.18.223 M8)", async ({ page }) => {
  await open(page, "/payments");
  // v0.18.223 Fable 2 M8 (contract.json#cardPayments.adminViews): GET /admin/payments/card and the alert Close.
  const closes: Array<{ url: string; body: unknown; key: string | undefined }> = [];
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-expose-headers": "*" };
  const alert = { alertKey: "refund_failed:T2008", zoneId: "Z001", tripId: "T2008", driverId: null, title: "Card refund refused", detail: "card_declined", createdAt: "2026-12-14T09:00:00Z", closedAt: null };
  let alertOpen = true;
  await page.route("**/admin/payments/card", (route) => route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({
    debts: [{ tripId: "T2008", riderId: "R1", amount: SEK(4500), status: "open", retries: 2, nextRetryAt: null, createdAt: "2026-12-14T08:00:00Z", paidAt: null }],
    disputes: [{ disputeId: "dp_1", tripId: "T2008", amount: SEK(3000), reason: "fraudulent", status: "lost", createdAt: "2026-12-10T08:00:00Z", closedAt: "2026-12-12T08:00:00Z", driverShareTaken: SEK(2400) }],
    heldShares: [], transfers: [], accounts: [{ driverId: "D1", firstName: "Ali", status: "pending", createdAt: "2026-12-01T08:00:00Z", updatedAt: "2026-12-01T08:00:00Z" }],
    alerts: alertOpen ? [alert] : [],
  }) }));
  await page.route("**/admin/payments/card-alerts/*/close", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    closes.push({ url: route.request().url(), body: route.request().postDataJSON(), key: route.request().headers()["idempotency-key"] });
    alertOpen = false;
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ ...alert, closedAt: "2026-12-14T10:00:00Z" }) });
  });
  await expect(page.getByTestId("payment-count")).not.toContainText("demo ledger");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  const failed = page.getByTestId("live-payments-failed");
  await expect(failed).not.toContainText("no card payment can fail");
  await expect(failed).not.toContainText("Not connected yet");
  await expect(failed.getByTestId("card-debt")).toContainText("T2008");
  await expect(failed.getByTestId("card-debt")).toContainText("45");
  await failed.getByLabel("Note (optional)").fill("Called the bank");
  await failed.getByRole("button", { name: "Close alert" }).click();
  await expect.poll(() => closes.length).toBe(1);
  expect(closes[0]!.url).toContain("/admin/payments/card-alerts/refund_failed%3AT2008/close");
  expect(closes[0]!.body).toEqual({ note: "Called the bank" });
  expect(closes[0]!.key).toBeTruthy();
  await expect(failed.getByRole("status")).toContainText("Alert closed.");
  await expect(failed.getByTestId("card-alert")).toHaveCount(0);
  await page.getByRole("tab", { name: "Disputes" }).click();
  await expect(page.getByTestId("card-dispute-rule")).toContainText("ONLY his share of the disputed amount");
  await expect(page.getByTestId("card-dispute")).toContainText("24");
  await page.getByRole("tab", { name: "Card money" }).click();
  await expect(page.getByTestId("card-account")).toContainText("Ali");
  // BQ-V45 (owner rule 1, admin-fake-by-group.md:30 Q2): no "Not connected yet" line and no voucher tools on live Payments.
  await expect(page.getByTestId("live-payments-card")).not.toContainText("Not connected yet");
  await page.getByRole("tab", { name: "Rules" }).click();
  // v0.18.226 P1 step 4 (contract.json#adminApproval): the old "One admin is enough" line is now the second approver card.
  await expect(page.getByTestId("second-approval-state")).toContainText("ON");
  await expect(page.getByTestId("live-payments-rules")).not.toContainText("Not connected yet");
  await page.getByRole("tab", { name: "Methods and tools" }).click();
  await expect(page.getByTestId("live-payments-tools")).toContainText("Settings › Payment methods");
  await expect(page.getByTestId("live-payments-tools")).not.toContainText(/Not connected yet|Vouchers/);
});

test("Live G8 fix 2: no English left in SV — the price rule, the dispatch status line and the cancel fee table", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { ...G8_ADMIN, language: "sv" }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  await signIn(page, "Kontrollpanel");
  await page.goto("/trips/T2008");
  await expect(page.getByTestId("trip-fare")).toContainText("Hur priset räknades fram · regel Inte kopplad än");
  await page.goto("/dispatch?zone=Z002&tab=rides");
  await expect(page.locator(".dx-fee-example")).toContainText("Bokad nu (Radar, Exklusiv)");
  await expect(page.getByText("min after accept")).toHaveCount(0);
  await expect(page.getByText(/Booked now|Exclusive/)).toHaveCount(0);
  await page.goto("/dispatch?zone=Z002");
  await expect(page.getByText(/Nya förfrågningar nu:/).first()).toBeVisible();
  await expect(page.getByText(/Nya förfrågningar nu: (Exclusive|None)/)).toHaveCount(0);
});
