import { expect, test, type Page } from "@playwright/test";
import { ADMIN, DRIVER, PAYOUTS, PAYOUT_ABOVE_ZERO, SOS_INCIDENT, fakeTripServer, signIn, type Incident } from "./live-fake";

/**
 * Links that name one record open that record, whatever the top bar has picked: "Open the case" on the SOS alarm opens
 * the case of another country and it can be worked on; a payout link never opens another payout than the named one.
 */
const SAFETY = ["overview.read", "trips.read", "riders.read", "drivers.read", "zones.read", "incidents.read", "safety.edit"];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*", "content-type": "application/json" };
const LINE = "This payout is not in the list shown here. Choose its country in the top bar, or open it from the driver's page.";
const PARIS = { ...SOS_INCIDENT, incidentId: "inc_fr", zoneId: "FR-PC", tripId: "TFR", driverId: "DFR" };

async function confirm(page: Page) {
  const modal = page.locator(".modal.open");
  if (!(await modal.isVisible().catch(() => false))) return;
  const reason = modal.getByLabel(/Reason/);
  if ((await reason.count()) && (await reason.first().evaluate((el) => el.tagName)) !== "SELECT") await reason.first().fill("SOS case");
  await modal.getByRole("button", { name: "Confirm" }).click();
}

test("the SOS alarm's Open the case opens a case of another country, and it is taken, levelled and solved", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { permissions: SAFETY }, drivers: [{ ...DRIVER }, { ...DRIVER, driverId: "DFR", firstName: "Marie", lastName: "Paris", zoneIds: ["FR-PC"] }], incidents: [{ ...SOS_INCIDENT }, PARIS] as Incident[] });
  await signIn(page);
  await page.goto("/?country=SE");
  await page.locator(".incident-ring", { hasText: "inc_fr" }).getByRole("link", { name: "Open the case" }).click();
  const view = page.getByRole("article", { name: "Case inc_fr" });
  await expect(view.getByRole("heading", { name: "inc_fr · New" })).toBeVisible();
  await expect(view.getByRole("link", { name: "Marie Paris" })).toBeVisible();
  // The top bar's country and its list stay as chosen.
  await expect(page.getByRole("heading", { level: 2, name: "Incidents in Sweden" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Cases" })).toContainText("inc_1");
  await expect(page.getByRole("complementary", { name: "Cases" })).not.toContainText("inc_fr");
  await view.getByRole("button", { name: "Take", exact: true }).click();
  await confirm(page);
  await expect(view.getByRole("heading", { name: "inc_fr · Taken" })).toBeVisible();
  await expect(view.locator(".op-owner")).toContainText("(you)");
  await view.getByRole("radio", { name: "Low" }).check();
  await view.getByRole("button", { name: "Change level" }).click();
  await confirm(page);
  await expect.poll(() => state.calls.some((call) => call.method === "POST" && call.path === "/api/v1/admin/incidents/inc_fr/level")).toBe(true);
  await view.getByLabel("Contact or outcome").fill("Rider safe");
  await view.getByRole("button", { name: "Solve", exact: true }).click();
  await confirm(page);
  await expect(view.getByRole("heading", { name: "inc_fr · Solved" })).toBeVisible();
});

test("the case of another country uses its own country's time limits, and the top bar stays", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: SAFETY }, incidents: [{ ...SOS_INCIDENT }, PARIS] as Incident[] });
  await page.route("**/api/v1/admin/incidents/settings?**", (route) => {
    const takeMin = new URL(route.request().url()).searchParams.get("country") === "FR" ? 45 : 3;
    return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ rev: 1, settings: { limits: { critical: { takeMin, solveMin: 99 } } } }) });
  });
  await signIn(page);
  await page.goto("/incidents?country=SE&case=inc_fr");
  await expect(page.getByRole("article", { name: "Case inc_fr" })).toContainText("Take within 45 min, solve within 99 min.");
  await page.getByRole("complementary", { name: "Cases" }).getByRole("button", { name: /inc_1/ }).click();
  await expect(page.getByRole("article", { name: "Case inc_1" })).toContainText("Take within 3 min, solve within 99 min.");
  await expect(page.getByRole("heading", { level: 2, name: "Incidents in Sweden" })).toBeVisible();
});

test("the bank-change question closes when another payout is chosen, and nothing is paid", async ({ page }) => {
  await fakeTripServer(page, { admin: { ...ADMIN, permissions: [...ADMIN.permissions, "finance.edit"] }, payouts: [{ ...PAYOUT_ABOVE_ZERO }, { ...PAYOUT_ABOVE_ZERO, payoutId: "PY2", driverName: "Bo Nord" }] });
  const paid: { path: string; body: unknown }[] = [];
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const body = route.request().postDataJSON() as { confirmBankHold?: boolean } | null;
    paid.push({ path: new URL(route.request().url()).pathname, body });
    if (body?.confirmBankHold) return route.fallback();
    return route.fulfill({ status: 409, headers: CORS, body: JSON.stringify({ code: "invalid_transition", message: "Bank hold", requestId: "r-409", retryable: false, reason: "bank_hold_active", details: ["oldLast4:1111", "newLast4:2222", "until:2026-12-30T10:00:00Z"] }) });
  });
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect(page.getByTestId("payout-bank-hold-ask")).toBeVisible();
  await page.locator("tr[data-payout=PY2]").click();
  await expect(detail).toContainText("Bo Nord");
  await expect(page.getByTestId("payout-bank-hold-ask")).toHaveCount(0);
  // Back on the first payout the question does not stand there by itself: Mark as paid asks again.
  await page.locator("tr[data-payout=PY1]").click();
  await expect(detail).toContainText("Anna Berg");
  await expect(page.getByTestId("payout-bank-hold-ask")).toHaveCount(0);
  expect(paid).toHaveLength(1);
  // On its own payout the question works as before.
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await page.getByTestId("payout-bank-hold-ask").getByRole("button", { name: "Mark paid anyway" }).click();
  await expect.poll(() => paid.map((call) => call.path.split("/").at(-2))).toEqual(["PY1", "PY1", "PY1"]);
});

test("Open in Payouts from a payout's own page names the payout's country and opens it", async ({ page }) => {
  await fakeTripServer(page, { admin: { ...ADMIN, permissions: [...ADMIN.permissions, "finance.edit"] }, payouts: [{ ...PAYOUTS[0]! }, { ...PAYOUTS[0]!, payoutId: "PYFR", driverName: "Marie Paris", zoneId: "FR-PC" }] });
  await signIn(page);
  await page.goto("/payouts/PYFR?country=FR");
  await page.getByRole("link", { name: "Open in Payouts" }).click();
  await expect(page).toHaveURL(/\/payouts\?payout=PYFR&country=FR$/);
  await expect(page.getByTestId("live-payout-detail")).toContainText("Marie Paris");
});

test("a case of another country that is already taken shows its owner at once", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: SAFETY }, incidents: [{ ...SOS_INCIDENT }, { ...PARIS, status: "investigating", takenBy: "A1", takenAt: "2026-10-26T09:22:00Z", version: 2 }] as Incident[] });
  await signIn(page);
  await page.goto("/incidents?country=SE&case=inc_fr");
  await expect(page.getByRole("article", { name: "Case inc_fr" }).locator(".op-owner")).toContainText("(you)", { timeout: 4_000 });
});

test("a payout link whose payout is not in the list opens no payout; a click on a row opens that one", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { ...ADMIN, permissions: [...ADMIN.permissions, "finance.edit"] }, payouts: [{ ...PAYOUT_ABOVE_ZERO }, { ...PAYOUT_ABOVE_ZERO, payoutId: "PY2", driverName: "Bo Nord" }] });
  await signIn(page);
  await page.goto("/payouts?payout=PYX");
  await expect(page.getByTestId("live-payout-list")).toContainText("Anna Berg");
  await expect(page.getByText(LINE)).toBeVisible();
  await expect(page.getByTestId("live-payout-detail")).toHaveCount(0);
  await expect(page.getByTestId("live-credit-ledger")).toHaveCount(0);
  await page.locator("tr[data-payout=PY2]").click();
  await expect(page.getByTestId("live-payout-detail")).toContainText("Bo Nord");
  await expect(page.getByText(LINE)).toHaveCount(0);
  await page.getByTestId("live-payout-detail").getByRole("button", { name: "Mark as paid" }).click();
  await expect.poll(() => state.calls.filter((call) => /\/payouts\/[^/]+\/paid$/.test(call.path)).map((call) => call.path)).toEqual(["/api/v1/admin/payouts/PY2/paid"]);
});
