import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Server #467 (contract 0.18.245 Refund.cardRefund; plan job 13): (a) Payments › card alerts: Card refunds that failed,
 * from GET /admin/refunds/card-failed, one row each with its one button Let the rider choose (a reason is sent); a server
 * without the list (404) shows nothing. (b) The trip page under Give money back: Refunds of this trip, one line each:
 * on its way / sent {date} / failed: the rider chooses again / not charged; "sent" only when confirmed.
 * Pictures (en, sv) where SHOTS points (default test-results/card-refund-state).
 */
const SHOTS = process.env["SHOTS"] ?? "test-results/card-refund-state";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "trips.intervene", "payments.refund", "finance.read", "finance.edit"];
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "card", paymentStatus: "partially_refunded", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(17000) } };
const refund = (refundId: string, amount: number, extra: Record<string, unknown>) => ({ refundId, paymentId: "pay_T2008", tripId: "T2008", amount: SEK(amount), reason: "Wrong route", status: "done", createdAt: "2026-12-22T20:00:00Z", destination: "card", ...extra });
const TRIP_REFUNDS = [
  refund("rf_a", 5000, { cardRefund: { state: "on_its_way" } }),
  refund("rf_b", 4000, { cardRefund: { state: "sent", sentAt: "2026-12-22T21:10:00Z" } }),
  refund("rf_c", 3000, { cardRefund: { state: "failed" } }),
  refund("rf_d", 2000, { cardRefund: { state: "not_charged" } }),
  refund("rf_e", 3000, { destination: null }),
  refund("rf_f", 1500, { destination: "wallet" }),
  refund("rf_g", 1000, { destination: "swish" }),
  refund("rf_h", 800, { destination: "bank" }),
  refund("rf_i", 24000, { cardRefund: { state: "on_its_way", amount: SEK(19000) } }),
  refund("rf_j", 6000, { status: "rejected", destination: null }),
];
const FAILED = [
  { failureId: "refund:T2008:1", tripId: "T2008", riderId: "R1", riderName: "Sara", amount: SEK(3000), createdAt: "2026-12-22T20:05:00Z", canLetChoose: true },
  { failureId: "refund:T2009:1", tripId: "T2009", riderId: "R2", amount: SEK(700), createdAt: "2026-12-21T18:30:00Z", canLetChoose: false },
];
const ALERT = { alertKey: "refund_paid_twice:rf_b", title: "A refund was paid twice: the card took it after all", detail: "rf_b · 40,00 kr · also to the wallet", tripId: "T2008", zoneId: "Z001", driverId: null, createdAt: "2026-12-22T21:12:00Z", closedAt: null };

async function open(page: Page, opts: { language?: string; failedList?: boolean; paidWith?: string } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { role: "super", permissions: PERMS, ...(opts.language ? { language: opts.language } : {}) }, trips: [{ ...structuredClone(FINISHED), ...(opts.paidWith ? { paymentMethod: opts.paidWith } : {}) }] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  const chose: unknown[] = [];
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    if (url.pathname === "/api/v1/admin/refunds" && url.searchParams.get("tripId") === "T2008") return json(route, 200, { items: TRIP_REFUNDS, nextCursor: null });
    if (url.pathname === "/api/v1/admin/refunds/card-failed") return opts.failedList === false ? json(route, 404, { code: "not_found", message: "Not found", requestId: "r-404", retryable: false }) : json(route, 200, { items: FAILED });
    if (url.pathname.endsWith("/let-rider-choose") && req.method() === "POST") {
      chose.push({ path: url.pathname, body: req.postDataJSON() });
      return json(route, 200, { failureId: "refund:T2008:1", tripId: "T2008", amount: SEK(3000), letChooseAt: "2026-12-22T22:30:00Z" });
    }
    if (url.pathname === "/api/v1/admin/payments/card") return json(route, 200, { debts: [], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: [ALERT] });
    return route.fallback();
  });
  return { state, chose };
}
async function signInSv(page: Page) {
  await page.goto("/");
  await page.locator('input[type="email"]').fill("owner@movera.se");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
}

test("trip page: one line per refund, where it really goes, and the card part's true state; sent only when confirmed", async ({ page }) => {
  await open(page);
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const lines = page.getByTestId("refund-box").getByTestId("trip-refund");
  await expect(lines).toHaveCount(10);
  await expect(lines.nth(0)).toHaveText(/50,00.* · Back to the card · On its way$/);
  await expect(lines.nth(1)).toHaveText(/40,00.* · Back to the card · Sent .+/);
  await expect(lines.nth(2)).toHaveText(/30,00.* · Back to the card · Failed: the rider chooses again$/);
  await expect(lines.nth(3)).toHaveText(/20,00.* · Back to the card · Not charged: nothing goes back$/);
  await expect(lines.nth(4)).toHaveText(/30,00.* · The rider chooses where it goes$/);
  // H's probe: a wallet refund (the Movera credit used on the ride) is not the rider's choice; nor Swish or the bank.
  await expect(lines.nth(5)).toHaveText(/15,00.* · Back to the Movera credit$/);
  await expect(lines.nth(6)).toHaveText(/10,00.* · To Swish$/);
  await expect(lines.nth(7)).toHaveText(/8,00.* · To the bank account$/);
  // L (c): the whole 240, the 190 back to the card and the 50 that lowered the open card debt; L (b): rejected goes nowhere.
  await expect(lines.nth(8)).toHaveText(/^240,00\s*kr · Back to the card 190,00\s*kr · On its way · 50,00\s*kr lowered the open card debt$/);
  await expect(lines.nth(9)).toHaveText(/^60,00\s*kr · Rejected$/);
  for (const i of [0, 2, 3, 4, 5, 6, 7]) await expect(lines.nth(i)).not.toContainText("Sent");
  await page.getByTestId("refund-box").screenshot({ path: `${SHOTS}/en-trip-refunds.png` });
});

test("trip page: a ride paid with Apple Pay gets its card refund back to Apple Pay", async ({ page }) => {
  await open(page, { paidWith: "apple_pay" });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2008");
  const lines = page.getByTestId("refund-box").getByTestId("trip-refund");
  await expect(lines.nth(0)).toHaveText(/50,00.* · Back to Apple Pay · On its way$/);
  await expect(lines.nth(4)).toHaveText(/30,00.* · The rider chooses where it goes$/);
  await expect(lines.nth(5)).toHaveText(/15,00.* · Back to the Movera credit$/);
  await expect(page.getByTestId("refund-box")).not.toContainText("Back to the card");
  await page.getByTestId("refund-box").screenshot({ path: `${SHOTS}/en-trip-refunds-apple-pay.png` });
});

// Decision 117: any method by its own name; one the panel does not know shows its own id, never the card.
for (const [paidWith, words] of [["klarna", "Back to Klarna"], ["twint", "Back to twint"]] as const) {
  test(`trip page: a ride paid with ${paidWith} gets its card refund back to ${paidWith}`, async ({ page }) => {
    await open(page, { paidWith });
    await signIn(page, "Dashboard");
    await page.goto("/trips/T2008");
    const lines = page.getByTestId("refund-box").getByTestId("trip-refund");
    await expect(lines.nth(0)).toHaveText(new RegExp(`50,00.* · ${words} · On its way$`));
    await expect(page.getByTestId("refund-box")).not.toContainText("Back to the card");
    await expect(page.getByTestId("refund-box")).not.toContainText("The rider chooses where it goes · On its way");
    await page.getByTestId("refund-box").screenshot({ path: `${SHOTS}/en-trip-refunds-${paidWith}.png` });
  });
}

test("Payments: Card refunds that failed, Let the rider choose sends the reason; paid twice in our words", async ({ page }) => {
  const { chose } = await open(page);
  await signIn(page, "Dashboard");
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  await expect(page.getByTestId("card-alert")).toContainText("A refund was paid twice: the card took it after all");
  const rows = page.getByTestId("card-refund-failed");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("T2008");
  await expect(rows.nth(0)).toContainText("Sara");
  await expect(rows.nth(1)).toContainText("No refund to change: check it in Stripe");
  // 0.18.254 givenBack: every row may be closed as given back (finance.edit); only Let the rider choose needs a refund row.
  await expect(rows.nth(1).getByRole("button", { name: "Let the rider choose" })).toHaveCount(0);
  await expect(rows.nth(1).getByRole("button")).toHaveText(["It is given back"]);
  const button = rows.nth(0).getByRole("button", { name: "Let the rider choose" });
  await expect(button).toBeDisabled();
  await rows.nth(0).getByLabel("Why?").fill("Card closed by the bank");
  await page.locator("main").screenshot({ path: `${SHOTS}/en-failed-card-refunds.png` });
  await button.click();
  await expect(page.getByTestId("card-refunds-failed").getByRole("status")).toHaveText("The rider can choose now.");
  expect(chose).toEqual([{ path: "/api/v1/admin/refunds/card-failed/refund%3AT2008%3A1/let-rider-choose", body: { reason: "Card closed by the bank" } }]);
});

test("a server without the list shows nothing more", async ({ page }) => {
  await open(page, { failedList: false });
  await signIn(page, "Dashboard");
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  await expect(page.getByTestId("card-alert")).toHaveCount(1);
  await expect(page.getByTestId("card-refunds-failed")).toHaveCount(0);
});

test.describe("sv", () => {
  test.use({ locale: "sv-SE" });
  test("sv: both pictures", async ({ page }) => {
    await open(page, { language: "sv" });
    await signInSv(page);
    await page.goto("/trips/T2008");
    await expect(page.getByTestId("trip-refund")).toHaveCount(10);
    await expect(page.getByTestId("trip-refund").nth(2)).toContainText("Misslyckades: resenären väljer igen");
    await expect(page.getByTestId("trip-refund").nth(5)).toContainText("Tillbaka till krediten från Movera");
    await page.getByTestId("refund-box").screenshot({ path: `${SHOTS}/sv-trip-refunds.png` });
    await page.goto("/payments");
    await page.getByRole("tab", { name: "Misslyckade och nya försök" }).click();
    await expect(page.getByTestId("card-refund-failed")).toHaveCount(2);
    await expect(page.getByTestId("card-alert")).toContainText("En återbetalning gjordes två gånger");
    await page.locator("main").screenshot({ path: `${SHOTS}/sv-failed-card-refunds.png` });
  });
});

test.describe("fr", () => {
  test.use({ locale: "fr-FR" });
  test("fr: the trip picture", async ({ page }) => {
    await open(page, { language: "fr" });
    await page.goto("/");
    await page.locator('input[type="email"]').fill("owner@movera.se");
    await page.locator('input[type="password"]').fill("correct-horse");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await page.goto("/trips/T2008");
    await expect(page.getByTestId("trip-refund")).toHaveCount(10);
    await expect(page.getByTestId("trip-refund").nth(5)).toContainText("Retour sur le crédit Movera");
    await page.getByTestId("refund-box").screenshot({ path: `${SHOTS}/fr-trip-refunds.png` });
  });
});
