import { expect, test, type Page } from "@playwright/test";
import { ADMIN, DRIVER, PAYOUTS, SOS_INCIDENT, fakeTripServer, signIn, type Incident } from "./live-fake";

/**
 * Links that name one record open that record, whatever the top bar has picked: "Open the case" on the SOS alarm opens
 * the case of another country and it can be worked on; a payout link never opens another payout than the named one.
 */
const SAFETY = ["overview.read", "trips.read", "riders.read", "drivers.read", "zones.read", "incidents.read", "safety.edit"];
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

test("a case of another country that is already taken shows its owner at once", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: SAFETY }, incidents: [{ ...SOS_INCIDENT }, { ...PARIS, status: "investigating", takenBy: "A1", takenAt: "2026-10-26T09:22:00Z", version: 2 }] as Incident[] });
  await signIn(page);
  await page.goto("/incidents?country=SE&case=inc_fr");
  await expect(page.getByRole("article", { name: "Case inc_fr" }).locator(".op-owner")).toContainText("(you)", { timeout: 4_000 });
});

test("a payout link whose payout is not in the list opens no payout; a click on a row opens that one", async ({ page }) => {
  const state = await fakeTripServer(page, { admin: { ...ADMIN, permissions: [...ADMIN.permissions, "finance.edit"] }, payouts: [{ ...PAYOUTS[0]! }, { ...PAYOUTS[0]!, payoutId: "PY2", driverName: "Bo Nord" }] });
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
