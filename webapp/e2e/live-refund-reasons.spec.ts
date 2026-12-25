import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn, type TripState } from "./live-fake";

/**
 * v0.18.226 P1 step 5 (contract.json#finish.refund.reasons; owner Q8): the admin picks who carries a trip refund —
 * Driver's fault (taken from the driver's next payouts), Movera's fault or Goodwill (Movera pays). Never preselected:
 * Give money back waits for the pick. An open card dispute = 409 trip_disputed in plain words. The approvals queue shows
 * the pick. Screenshots (sv) in docs/gates/refund-reasons/.
 */
const SHOTS = "docs/gates/refund-reasons";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "dispatch.edit", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "approval.decide"];
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };
const posted = (state: TripState) => state.calls.filter((call) => call.method === "POST" && call.path.endsWith("/trips/T2008/refund"));

async function open(page: Page, language?: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { role: "super", permissions: PERMS, ...(language ? { language } : {}) }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  return state;
}
async function signInSv(page: Page) {
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
}

test("trip page: no reason preselected; each reason is sent as reasonCode; only Driver's fault shows the driver notice line", async ({ page }) => {
  const state = await open(page);
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const money = page.getByTestId("live-trip-money");
  const give = money.getByRole("button", { name: "Give money back" });
  for (const [label, code] of [["Driver's fault", "driver_fault"], ["Movera's fault", "movera_fault"], ["Goodwill", "goodwill"]] as const) {
    await money.getByLabel("Refund amount").fill("10");
    await money.getByLabel("Why", { exact: true }).fill(`Case ${code}`);
    for (const other of ["Driver's fault", "Movera's fault", "Goodwill"]) await expect(money.getByLabel(other)).not.toBeChecked();
    await expect(give).toBeDisabled();
    await money.getByLabel(label).check();
    await expect(money.getByTestId("refund-driver-notice")).toHaveCount(code === "driver_fault" ? 1 : 0);
    await expect(money.getByTestId("refund-reason-help")).toBeVisible();
    await give.click();
    await expect.poll(() => posted(state).length).toBeGreaterThanOrEqual(1);
    await expect.poll(() => posted(state).at(-1)?.body).toMatchObject({ reason: `Case ${code}`, reasonCode: code });
    expect(posted(state).at(-1)!.body).not.toHaveProperty("fromDriver");
    await expect(money.getByRole("status").first()).toContainText("Refund made");
  }
  expect(posted(state)).toHaveLength(3);
});

test.describe("sv", () => {
  test.use({ locale: "sv-SE" });
  test("sv: the picker on the trip page, an open dispute refused in plain words, the queue row with the reason", async ({ page }) => {
    const state = await open(page, "sv");
    await page.route(`${API}/api/v1/admin/**`, async (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const url = new URL(req.url());
      if (req.method() === "POST" && url.pathname.endsWith("/trips/T2008/refund")) {
        state.calls.push({ method: "POST", path: url.pathname, body: req.postDataJSON(), headers: req.headers() } as never);
        return json(route, 409, { code: "conflict", reason: "trip_disputed", message: "The bank is handling a dispute for this ride. Refund after it is decided.", requestId: "r-409", retryable: false });
      }
      if (url.pathname === "/api/v1/admin/payments/second-approval" && req.method() === "GET") return json(route, 200, { on: true, maxMinor: { SEK: 200000, EUR: 18000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000 } } });
      const waiting = { approvalId: "apr_5", action: "trip.refund", targetType: "refund", targetId: "T2008", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-17T09:00:00Z", amount: SEK(250000), reasonCode: "driver_fault" };
      if (url.pathname === "/api/v1/admin/approvals/apr_5") return json(route, 200, { approval: waiting, payer: "driver", earlier: { items: [], more: false } });
      if (url.pathname === "/api/v1/admin/approvals") {
        const items = url.searchParams.get("status") === "pending_approval" ? [waiting] : [];
        return json(route, 200, { items });
      }
      return route.fallback();
    });
    await signInSv(page);
    await page.goto("/trips/T2008");
    const money = page.getByTestId("live-trip-money");
    await money.getByLabel("Återbetalningsbelopp").fill("50");
    await money.getByLabel("Varför", { exact: true }).fill("Fel rutt");
    await money.getByLabel("Förarens fel").check();
    await expect(money.getByTestId("refund-reason-help")).toContainText("Förarens fel: dras från förarens nästa utbetalningar; föraren ser det");
    await money.getByTestId("refund-reason").screenshot({ path: `${SHOTS}/sv-1-picker.png` });
    await money.getByRole("button", { name: "Ge tillbaka pengar" }).click();
    await expect(money).toContainText("Banken hanterar en tvist för den här resan. Återbetala när den är avgjord.");
    await expect(money).not.toContainText("Återbetalning gjord");
    await money.screenshot({ path: `${SHOTS}/sv-3-disputed.png` });
    // The queue is the Approvals page (owner 25 Dec): who carries the refund stands in the request's window.
    await page.goto("/approvals");
    await page.getByTestId("approval-open").first().click();
    await expect(page.getByRole("dialog")).toContainText(/Vem betalar\s*Föraren betalar/);
    await page.getByRole("dialog").screenshot({ path: `${SHOTS}/sv-2-queue.png` });
  });
});

/** Payment audit 9 (server #446): the box says what the server answered, and never offers more than what is left. */
const MIXED = { ...FINISHED, paymentMethod: "card", walletApplied: SEK(3000), fare: SEK(10000), paymentStatus: "partially_refunded", moneySplit: { riderPaid: SEK(8000), driverTotal: SEK(6000), movera: SEK(2000), debtCollected: SEK(0), refunded: SEK(2000) },
  cardPayment: { state: "captured", hold: SEK(8400), captured: SEK(7000), availableOn: null, refundQueued: SEK(0), refundSent: SEK(2000), refundRefused: SEK(0), debt: null, openDisputes: 0 } };
for (const [language, tooMuch, split, credit, card] of [
  ["en", "At most 80,00 kr can be refunded.", "Back to card: 50,00 kr. The rest, 20,00 kr, was paid with Movera credit.", "Back as Movera credit.", "The card gets it back"],
  ["sv", "Högst 80,00 kr kan återbetalas.", "Tillbaka till kortet: 50,00 kr. Resten, 20,00 kr, betalades med Movera-kredit.", "Tillbaka som Movera-kredit.", "Kortet får tillbaka det"],
  ["fr", "Au plus 80,00 kr peut être remboursé.", "Remboursé sur la carte\u00a0: 50,00 kr. Le reste, 20,00 kr, a été payé avec du crédit Movera.", "Rendu en crédit Movera.", "La carte le récupère"],
] as const) {
  test(`${language}: a card ride partly paid with Movera credit: the most that is left, and what the server answered`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await fakeTripServer(page, { admin: { role: "super", permissions: PERMS, language }, trips: [structuredClone(MIXED)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
    await fakeSettings(page);
    const answers = [{ amount: SEK(5000), destination: "card" }, { amount: SEK(1000), destination: "wallet" }];
    await page.route(`${API}/api/v1/admin/trips/T2008/refund`, (route) => route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS })
      : json(route, 201, { refundId: "rfd_1", tripId: "T2008", status: "done", reason: "x", ...answers.shift() }));
    await signInSv(page);
    await page.goto("/trips/T2008");
    const money = page.getByTestId("live-trip-money");
    const give = money.locator('button[data-command="admin.trip.partRefund"]');
    const fill = async (sum: string) => {
      await money.locator('[data-testid="refund-box"] input[inputmode="decimal"]').fill(sum);
      await money.locator('[data-testid="refund-box"] .op-inline > input:not([type="radio"])').first().fill("Fel rutt");
      await money.getByTestId("refund-reason").locator('input[type="radio"]').nth(1).check();
    };
    await fill("80,01");
    await expect(money.getByTestId("refund-too-much")).toContainText(tooMuch);
    await expect(give).toBeDisabled();
    await fill("70");
    await expect(money.getByTestId("refund-too-much")).toHaveCount(0);
    await give.click();
    await expect(money.getByRole("status").first()).toContainText(split);
    await fill("10");
    await give.click();
    await expect(money.getByRole("status").first()).toContainText(credit);
    await expect(money.getByRole("status").first()).not.toContainText(card);
  });
}

/** The server refuses above what the rider really paid and has not got back (refund_too_large): both places say that sum. */
const paidRide = (riderPaid: number, more: object = {}) => ({ ...FINISHED, fare: SEK(21700), moneySplit: { ...FINISHED.moneySplit, riderPaid: SEK(riderPaid) }, ...more });
for (const [what, trip, over, most, exact] of [
  ["a promotion paid a part", paidRide(19730), "197,31", "197,30", "197,30"],
  ["Movera credit paid a part: it is the rider's money, so it can go back", paidRide(21700, { paymentMethod: "card", walletApplied: SEK(5000) }), "217,01", "217,00", "217"],
  ["an earlier refund", paidRide(13700, { paymentStatus: "partially_refunded", moneySplit: { ...FINISHED.moneySplit, riderPaid: SEK(13700), refunded: SEK(8000) } }), "137,01", "137,00", "137"],
] as const) {
  test(`the most that can be refunded, in the dialog and in the box: ${what}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [structuredClone(trip)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
    await fakeSettings(page);
    await signIn(page, "Dashboard");
    await page.goto("/trips/T2008");
    const box = page.getByTestId("refund-box");
    await box.locator('input[inputmode="decimal"]').fill(over);
    await expect(box.getByTestId("refund-too-much")).toContainText(`At most ${most} kr can be refunded.`);
    await box.locator('input[inputmode="decimal"]').fill(exact);
    await expect(box.getByTestId("refund-too-much")).toHaveCount(0);
    await page.getByRole("button", { name: "Refund", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Refund trip" });
    await dialog.getByLabel("Reason (required)").fill("Wrong route");
    await dialog.getByLabel("Movera's fault").check();
    await dialog.getByLabel("Amount (kr)").fill(over);
    await expect(dialog).toContainText(`At most ${most} kr can be refunded.`);
    await expect(dialog.getByRole("button", { name: "Refund", exact: true })).toBeDisabled();
    await dialog.getByLabel("Amount (kr)").fill(exact);
    await expect(dialog).not.toContainText("can be refunded.");
    await expect(dialog.getByRole("button", { name: "Refund", exact: true })).toBeEnabled();
  });
}
