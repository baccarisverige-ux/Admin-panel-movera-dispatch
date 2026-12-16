import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, DRIVER, OWNER, fakeTripServer, signIn } from "./live-fake";

/**
 * Fable 2 D/E, driver page › Weekly payouts (contract.json#driverPayoutDetails) against the faked server:
 * D: cash he already has and his carried / last week's debt are taken off the payout: shown with a minus.
 * E: an adjustment saved with "Add or take money" goes into the NEXT payout (payoutId null until the payout run): the
 *    driver view shows it at once under "Next payout", while GET /admin/payouts does not list it yet.
 * Follow-up C: the payout shown takes off breakdown.debt fromLastWeek (not inside Payout.amount: the transfer is
 *    Payout.amount - fromLastWeek). Follow-up D: the waiting adjustments are the server's (GET payout-adjustments), so a
 *    reload shows them; 409 duplicate_adjustment is said clearly.
 */
const FINANCE_ADMIN = { permissions: [...ADMIN.permissions, "finance.read", "finance.edit"] };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

const PAYOUT = {
  payoutId: "po_1", driverId: "D1001", zoneId: "Z001", amount: SEK(93000), status: "paid", periodStart: "2026-12-01T00:00:00Z", periodEnd: "2026-12-08T00:00:00Z", paidAt: "2026-12-09T08:00:00Z",
  breakdown: { rides: SEK(100000), tips: SEK(5000), ridesAndTips: SEK(105000), cashReceived: SEK(12000), debt: { amount: SEK(-8000), state: "fromLastWeek" }, moveraGets: SEK(20000) },
  adjustments: [],
};

type Adjustment = { adjustmentId: string; type: string; label: string; amount: { amountMinor: number; currency: string }; createdAt: string; payoutId: null };

async function open(page: Page, options: { waiting?: Adjustment[]; refuse?: string; payout?: Record<string, unknown>; driver?: Record<string, unknown> } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: FINANCE_ADMIN, ...(options.driver ? { drivers: [{ ...DRIVER, ...options.driver }, { ...OWNER }] as never } : {}) });
  const posts: unknown[] = [];
  // D: the server's adjustments not in a payout yet (newest first); a saved one is added to it.
  const waiting: Adjustment[] = [...(options.waiting ?? [])];
  await page.route(`${API}/api/v1/admin/payouts?**`, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : json(route, 200, { items: [options.payout ?? PAYOUT], nextCursor: null })));
  await page.route(`${API}/api/v1/admin/drivers/*/payout-adjustments`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (route.request().method() === "GET") return json(route, 200, { items: waiting });
    const body = route.request().postDataJSON() as { type: string; amount: { amountMinor: number; currency: string }; reason: string };
    posts.push(body);
    if (options.refuse) return json(route, 409, { code: "conflict", message: "Conflict", reason: options.refuse });
    const saved: Adjustment = { adjustmentId: `adj_${posts.length}`, type: body.type, label: body.reason, amount: body.amount, createdAt: "2026-12-15T10:00:00Z", payoutId: null };
    waiting.unshift(saved);
    return json(route, 201, saved);
  });
  await signIn(page);
  await page.goto("/drivers/D1001");
  const box = page.getByTestId("driver-payouts");
  const table = box.getByTestId("driver-payouts-table");
  await expect(table).toBeVisible();
  return { posts, box, table, waiting };
}

test("D: cash received and debt are shown with a minus (money taken off the payout)", async ({ page }) => {
  const { table } = await open(page);
  const row = table.locator("tbody tr").first();
  await expect(row.locator("td").nth(4)).toHaveText("-120,00 kr");
  await expect(row.locator("td").nth(5)).toHaveText("-80,00 kr · From last week");
  await expect(row.locator("td").nth(7)).toHaveText("850,00 kr");
});

test("E: a saved adjustment shows at once under Next payout, before the payout run lists it", async ({ page }) => {
  const { posts, box, table } = await open(page);
  const form = box.getByTestId("payout-adjust-form");
  await form.getByLabel("Amount").fill("50");
  await form.getByLabel("Type").selectOption("bonus");
  await form.getByLabel("Reason").fill("Helgbonus");
  await form.getByRole("button", { name: "Save" }).click();
  await page.locator(".modal.open").last().getByRole("button", { name: "Save" }).click();
  await expect.poll(() => posts.length).toBe(1);
  await expect(box.getByRole("status")).toHaveText("Saved. It is in the driver's next payout.");
  await expect(box.getByTestId("waiting-adjustments")).toContainText("Bonus: Helgbonus +50,00 kr");
  const next = table.getByTestId("driver-payouts-next");
  await expect(next).toContainText("Next payout");
  await expect(next.locator("td").nth(3)).toHaveText("50,00 kr");
});

test("C: the payout shown already takes off the debt from last week (what the driver gets)", async ({ page }) => {
  const { table } = await open(page);
  const row = table.locator("tbody tr").first();
  await expect(row.locator("td").nth(5)).toHaveText("-80,00 kr · From last week");
  await expect(row.locator("td").nth(7)).toHaveText("850,00 kr");
});

test("D: the waiting adjustments come from the server: shown on open and again after a reload", async ({ page }) => {
  const { box, table } = await open(page, { waiting: [{ adjustmentId: "adj_7", type: "correction", label: "Fel tur", amount: SEK(-3000), createdAt: "2026-12-14T09:00:00Z", payoutId: null }] });
  await expect(box.getByTestId("waiting-adjustments")).toContainText("Correction: Fel tur -30,00 kr");
  await expect(table.getByTestId("driver-payouts-next").locator("td").nth(3)).toHaveText("-30,00 kr");
  await page.reload();
  await expect(page.getByTestId("driver-payouts").getByTestId("waiting-adjustments")).toContainText("Correction: Fel tur -30,00 kr");
});

test("D: an identical unpaid adjustment (409 duplicate_adjustment) is said clearly", async ({ page }) => {
  const { box } = await open(page, { refuse: "duplicate_adjustment" });
  const form = box.getByTestId("payout-adjust-form");
  await form.getByLabel("Amount").fill("50");
  await form.getByLabel("Reason").fill("Helgbonus");
  await form.getByRole("button", { name: "Save" }).click();
  const modal = page.locator(".modal.open").last();
  await modal.getByRole("button", { name: "Save" }).click();
  await expect(modal.getByRole("alert")).toHaveText("This adjustment is already saved and waiting for the next payout (same type, amount, reason and trip). Nothing new was saved.");
});

test("4a: the confirm dialog names the driver by his full name (first + last)", async ({ page }) => {
  const { box } = await open(page);
  const form = box.getByTestId("payout-adjust-form");
  await form.getByLabel("Amount").fill("77");
  await form.getByLabel("Reason").fill("Fel tur");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".modal.open").last()).toContainText("Add or take money for Anna Berg");
});

const goTo = (page: Page, path: string) => page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, path);

test("B: the Add or take money form is each driver's own: nothing typed for Anna shows on Bo's page", async ({ page }) => {
  await open(page);
  // Both drivers read once (as an admin going back and forth): the page then stays mounted between them.
  await goTo(page, "/drivers/D1000");
  await expect(page.locator("h2", { hasText: "Bo Nord" })).toBeVisible();
  await goTo(page, "/drivers/D1001");
  await expect(page.locator("h2", { hasText: "Anna Berg" })).toBeVisible();
  const form = page.getByTestId("driver-payouts").getByTestId("payout-adjust-form");
  await form.getByLabel("Add or take").selectOption("take");
  await form.getByLabel("Amount").fill("77");
  await form.getByLabel("Reason").fill("Fel tur");
  // Another driver's page in the same tab (the router keeps the page mounted): his form starts empty.
  await goTo(page, "/drivers/D1000");
  await expect(page.locator("h2", { hasText: "Bo Nord" })).toBeVisible();
  const next = page.getByTestId("driver-payouts").getByTestId("payout-adjust-form");
  await expect(next.getByLabel("Amount")).toHaveValue("");
  await expect(next.getByLabel("Reason")).toHaveValue("");
  await expect(next.getByLabel("Add or take")).toHaveValue("add");
});

// Follow-up C: the lost-dispute part held out of the transfer ("dsp_…_held", negative) is taken off too, and Payments ›
// Payouts "Driver gets" is the same number as the driver page's Payout (one helper, payoutShown).
const HELD_PAYOUT = {
  ...PAYOUT, status: "pending", paidAt: null, driverName: "Anna Berg", createdAt: "2026-12-08T01:00:00Z", source: "weekly", tripCount: 4, lines: [],
  summary: { driverGets: SEK(105000), moveraGets: SEK(20000) },
  breakdown: { ...PAYOUT.breakdown, other: SEK(-2000) },
  adjustments: [{ adjustmentId: "dsp_77_held", type: "dispute", label: "Card payment disputed", tripId: "T2001", amount: SEK(-2000), createdAt: "2026-12-05T10:00:00Z", payoutId: "po_1" }],
};

test("C: the payout shown takes off the held dispute share too; Payments › Payouts Driver gets shows the same number", async ({ page }) => {
  const { table } = await open(page, { payout: HELD_PAYOUT });
  // 930,00 − 80,00 (from last week) − 20,00 (held dispute share) = 830,00 kr
  await expect(table.locator("tbody tr").first().locator("td").nth(7)).toHaveText("830,00 kr");
  await page.goto("/payouts");
  await expect(page.getByTestId("live-payout-summary").locator('[data-line="driverGets"]')).toContainText("830,00 kr");
  await expect(page.getByTestId("live-payout-row-summary").first()).toContainText("830,00 kr");
});

// Wallet follow-up 4b: the adjustment's currency is the driver's home currency (his country), not his zone's.
test("4b: a French driver in a Stockholm zone: Add or take money is in EUR and the POST sends EUR", async ({ page }) => {
  const { posts, box } = await open(page, { driver: { country: "FR" } });
  const form = box.getByTestId("payout-adjust-form");
  await expect(form).toContainText("Amount (EUR)");
  await form.getByLabel("Amount").fill("12,50");
  await form.getByLabel("Reason").fill("Fel tur");
  await form.getByRole("button", { name: "Save" }).click();
  await page.locator(".modal.open").last().getByRole("button", { name: "Save" }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect((posts[0] as { amount: unknown }).amount).toEqual({ amountMinor: 1250, currency: "EUR" });
});

// Wallet follow-up 2 (movera-contracts #255 breakdown.held): the part of a paid payout's card transfer held out and sent
// later. Still held: taken off "Paid X" (what reached the bank) and said in the details; sent: said, nothing taken off.
const HELD_LATER = (state: "held" | "sent") => ({ ...HELD_PAYOUT, status: "paid", paidAt: "2026-12-09T08:00:00Z", adjustments: [], breakdown: { ...PAYOUT.breakdown, held: { amount: SEK(15000), state } } });

test("2: a part still held: Payout and Driver gets take it off; the details say Held, sent later", async ({ page }) => {
  const { table } = await open(page, { payout: HELD_LATER("held") });
  const row = table.locator("tbody tr").first();
  // 930,00 − 80,00 (from last week) − 150,00 (still held) = 700,00 kr
  await expect(row.locator("td").nth(7)).toContainText("700,00 kr");
  await expect(row.getByTestId("payout-held")).toHaveText("Held, sent later: 150,00 kr");
  await page.goto("/payouts");
  await expect(page.getByTestId("live-payout-summary").locator('[data-line="driverGets"]')).toContainText("700,00 kr");
  await expect(page.getByTestId("live-payout-detail").getByTestId("payout-held")).toHaveText("Held, sent later: 150,00 kr");
});

test("2: all of it sent later: nothing more taken off; the details say Sent later", async ({ page }) => {
  const { table } = await open(page, { payout: HELD_LATER("sent") });
  const row = table.locator("tbody tr").first();
  await expect(row.locator("td").nth(7)).toContainText("850,00 kr");
  await expect(row.getByTestId("payout-held")).toHaveText("Sent later: 150,00 kr");
  await page.goto("/payouts");
  await expect(page.getByTestId("live-payout-detail").getByTestId("payout-held")).toHaveText("Sent later: 150,00 kr");
});
