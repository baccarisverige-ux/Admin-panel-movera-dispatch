import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, PAYOUTS, PAYOUT_ABOVE_ZERO, fakeTripServer, signIn } from "./live-fake";

/**
 * Contract v0.18.312 (contract.json#payoutById): a link that names a payout opens it, also when it is not in the loaded
 * list. PYOLD is an old payout of the same country, PYFR one of another country; the list holds only PY1.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) }));
const FINANCE = ["overview.read", "trips.read", "drivers.read", "riders.read", "zones.read", "payments.read", "finance.read"];
const detail = (page: Page) => page.getByTestId("live-payout-detail");

async function payoutServer(page: Page, options: { edit?: boolean; serverAlerts?: unknown[]; cardAlerts?: unknown[] } = {}) {
  const state = await fakeTripServer(page, { admin: { ...ADMIN, permissions: options.edit === false ? FINANCE : [...FINANCE, "finance.edit"] }, payouts: [{ ...PAYOUTS[0]! }], ...(options.serverAlerts ? { serverAlerts: options.serverAlerts } : {}) } as never);
  const others: Record<string, Record<string, unknown>> = {
    PYOLD: { ...PAYOUT_ABOVE_ZERO, payoutId: "PYOLD", driverName: "Bo Nord" },
    PYFR: { ...PAYOUTS[0]!, payoutId: "PYFR", driverName: "Marie Paris", zoneId: "FR-PC" },
  };
  const paid: string[] = [];
  await page.route(/\/api\/v1\/admin\/payouts\/PY[A-Z0-9]+(\/paid)?$/, (route) => {
    const [, id, act] = /\/payouts\/([^/]+)(\/paid)?$/.exec(new URL(route.request().url()).pathname)!;
    const row = others[id!] ?? (id === "PY1" ? state.payouts[0] : undefined);
    if (!row) return json(route, 404, { code: "not_found", message: "No such payout.", requestId: "r-404p", retryable: false, reason: "payout_not_found" });
    if (act && route.request().method() === "POST") { paid.push(id!); row["status"] = "paid"; row["paidAt"] = "2026-10-27T10:05:00Z"; }
    return json(route, 200, row);
  });
  if (options.cardAlerts) await page.route("**/api/v1/admin/payments/card", (route) => json(route, 200, { debts: [], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: options.cardAlerts }));
  return { state, paid };
}

test("a named payout that is not in the list opens in the same card, and Mark as paid pays that one", async ({ page }) => {
  const { paid } = await payoutServer(page);
  await signIn(page);
  await page.goto("/payouts?payout=PYOLD");
  await expect(detail(page)).toContainText("Bo Nord");
  await expect(page.getByTestId("live-payout-list")).toContainText("Anna Berg");
  await expect(page.getByTestId("live-payout-list")).not.toContainText("Bo Nord");
  await detail(page).getByRole("button", { name: "Mark as paid" }).click();
  await expect(detail(page)).toContainText("Paid 2026-10-27.");
  await expect(detail(page)).toContainText("Bo Nord");
  await expect(detail(page).getByRole("button", { name: "Mark as paid" })).toBeDisabled();
  expect(paid).toEqual(["PYOLD"]);
});

test("a payout of another country than the one picked opens", async ({ page }) => {
  await payoutServer(page);
  await signIn(page);
  await page.goto("/payouts?country=SE&payout=PYFR");
  await expect(detail(page)).toContainText("Marie Paris");
});

test("without the right to change money the payout opens without Mark as paid", async ({ page }) => {
  await payoutServer(page, { edit: false });
  await signIn(page);
  await page.goto("/payouts?payout=PYOLD");
  await expect(detail(page)).toContainText("Bo Nord");
  await expect(detail(page).getByRole("button", { name: "Mark as paid" })).toHaveCount(0);
});

test("without the right to change money the list's payouts have no Mark as paid either", async ({ page }) => {
  await payoutServer(page, { edit: false });
  await signIn(page);
  await page.goto("/payouts");
  await expect(detail(page)).toContainText("Anna Berg");
  await expect(detail(page).getByRole("button", { name: "Mark as paid" })).toHaveCount(0);
});

test("a payout the admin cannot open: Payout not found, no card; Back to payouts shows the list's first", async ({ page }) => {
  await payoutServer(page);
  await signIn(page);
  await page.goto("/payouts?payout=PYX");
  const missing = page.getByTestId("record-missing");
  await expect(missing).toContainText("Payout not found");
  await expect(missing).toContainText("There is no payout PYX you can open. It may be in another country or zone, it may have been deleted, or the address is wrong.");
  await expect(detail(page)).toHaveCount(0);
  await expect(page.getByTestId("live-payout-not-listed")).toHaveCount(0);
  await missing.getByRole("link", { name: "Back to payouts" }).click();
  await expect(missing).toHaveCount(0);
  await expect(detail(page)).toContainText("Anna Berg");
});

test("the payout's own address opens one that is not in the list, and its link opens it in Payouts", async ({ page }) => {
  await payoutServer(page);
  await signIn(page);
  await page.goto("/payouts/PYOLD");
  await expect(page.getByTestId("record-detail")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Payout PYOLD" })).toBeVisible();
  await page.getByRole("link", { name: "Open in Payouts" }).click();
  await expect(detail(page)).toContainText("Bo Nord");
  await page.goto("/payouts/PYX");
  await expect(page.getByTestId("record-missing")).toContainText("Payout not found");
});

test("the alert of a big payout opens that payout", async ({ page }) => {
  const { state } = await payoutServer(page, { serverAlerts: [{ alertId: "payout_big:PYOLD", kind: "payout_big", level: "important", title: "Bo's payout is 9 000 kr", zoneId: "Z001", country: "SE", since: "2026-10-27T09:44:00Z", state: "open", ref: { payoutId: "PYOLD" } }] });
  // The alert setting "Open the page to fix it" is on: each alert has "Open".
  state.alertBook = { rev: 1, settings: { extras: { fixLink: true } }, rules: [], records: [], mutes: {}, quiet: { on: false, from: "22:00", to: "07:00" }, people: [] };
  await signIn(page);
  await page.goto("/alerts");
  await page.locator('a[href*="/payouts/PYOLD"]').first().click();
  await expect(page.getByRole("heading", { level: 2, name: "Payout PYOLD" })).toBeVisible();
  await expect(page.getByTestId("record-detail")).toBeVisible();
});

test("the card alert of a refused transfer opens that payout", async ({ page }) => {
  await payoutServer(page, { cardAlerts: [{ alertKey: "transfer_refused:card_payout:PYOLD", zoneId: "Z001", tripId: null, driverId: "D1001", title: "Transfer refused", detail: "account_closed", createdAt: "2026-12-15T09:00:00Z", closedAt: null }] });
  await signIn(page);
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  await page.getByTestId("card-alert-payout").click();
  await expect(page).toHaveURL(/\/payouts\?payout=PYOLD/);
  await expect(detail(page)).toContainText("Bo Nord");
  await expect(detail(page).getByLabel("Why mark it paid? (how it was paid)")).toBeVisible();
});

test("without the right to change money a refused transfer's payout has no reason field either", async ({ page }) => {
  await payoutServer(page, { edit: false, cardAlerts: [{ alertKey: "transfer_refused:card_payout:PYOLD", zoneId: "Z001", tripId: null, driverId: "D1001", title: "Transfer refused", detail: "account_closed", createdAt: "2026-12-15T09:00:00Z", closedAt: null }] });
  const alertsRead = page.waitForResponse("**/api/v1/admin/payments/card");
  await signIn(page);
  await page.goto("/payouts?payout=PYOLD");
  await expect(detail(page)).toContainText("Bo Nord");
  await alertsRead;
  await page.waitForLoadState("networkidle");
  await expect(detail(page).getByTestId("payout-paid-reason")).toHaveCount(0);
  await expect(detail(page).getByRole("button", { name: "Mark as paid" })).toHaveCount(0);
});
