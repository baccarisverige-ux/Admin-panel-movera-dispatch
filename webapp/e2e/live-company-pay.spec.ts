import { expect, test, type Route } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * L-COMPANY-PAY release 1, admin half (contracts 0.18.254, D's text: companyPay.admin, payee, companyPayout, leftDriver;
 * leading 07:02). Admin › Payouts shows each payout's payee (the driver, or "Company: <name>") and a company payout's
 * memberLines; a left driver's company payout is closed only by Mark as paid with a reason (no notice: the server's).
 * Release 1: Payout.driverId = the member, one memberLines row. No sending switch here.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const FINANCE = { admin: { ...ADMIN, permissions: [...ADMIN.permissions, "finance.edit"] } };
const COMPANY = { payee: { kind: "company", fleetId: "F1", name: "Taxi Nord AB" }, amount: { amountMinor: 41600, currency: "SEK" }, memberLines: [{ driverId: "D1001", driverName: "Anna Berg", amount: { amountMinor: 41600, currency: "SEK" }, tripCount: 3 }] };
const WORDS = {
  en: { landing: "Dashboard", company: "Company: Taxi Nord AB", driver: "Driver", rides: "Trips" },
  sv: { landing: "Kontrollpanel", company: "Företag: Taxi Nord AB", driver: "Förare", rides: "Resor" },
  fr: { landing: "Tableau de bord", company: "Société\u00a0: Taxi Nord AB", driver: "Chauffeur", rides: "Courses" },
} as const;

for (const language of ["en", "sv", "fr"] as const) {
  test(`a company payout, ${language}: the payee says the company in the list and the card, with the member's line`, async ({ page }) => {
    const state = await fakeTripServer(page, { admin: { ...FINANCE.admin, language } });
    state.payouts[0] = { ...state.payouts[0]!, ...COMPANY };
    await signIn(page, WORDS[language].landing);
    await page.goto("/payouts");
    await expect(page.getByTestId("live-payout-list").locator("tr[data-payout=PY1]")).toContainText(WORDS[language].company);
    const detail = page.getByTestId("live-payout-detail");
    await expect(detail.locator("h3")).toContainText(WORDS[language].company);
    const lines = detail.getByTestId("payout-member-lines");
    await expect(lines.locator("thead")).toContainText(WORDS[language].driver);
    await expect(lines.locator("thead")).toContainText(WORDS[language].rides);
    await expect(lines.locator("tbody tr")).toHaveCount(1);
    await expect(lines.locator("tbody tr").first()).toContainText("Anna Berg");
    await expect(lines.locator("tbody tr").first()).toContainText("3");
    await expect(lines.locator("tbody tr").first()).toContainText("416");
  });
}

for (const [name, payee] of [["an older server (no payee)", undefined], ["payee kind driver", { kind: "driver", name: "Anna Berg" }]] as const) {
  test(`a driver's own payout, ${name}: the driver's name, no company and no member lines`, async ({ page }) => {
    const state = await fakeTripServer(page, FINANCE);
    if (payee) state.payouts[0] = { ...state.payouts[0]!, payee };
    await signIn(page);
    await page.goto("/payouts");
    await expect(page.getByTestId("live-payout-list").locator("tr[data-payout=PY1]")).toContainText("Anna Berg");
    await expect(page.getByTestId("live-payout-list")).not.toContainText("Company");
    await expect(page.getByTestId("payout-member-lines")).toHaveCount(0);
  });
}

test("leftDriver: a left driver's company payout asks for the reason at once, names the company, and Mark as paid sends it", async ({ page }) => {
  const state = await fakeTripServer(page, FINANCE);
  state.payouts[0] = { ...state.payouts[0]!, ...COMPANY };
  const index = state.drivers.findIndex((driver) => driver.driverId === "D1001");
  state.drivers[index] = { ...state.drivers[index]!, fleet: undefined } as never; // no longer in Taxi Nord AB
  const bodies: unknown[] = [];
  await page.route("**/api/v1/admin/payouts/*/paid", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = (route.request().postDataJSON() ?? {}) as { reason?: string };
    bodies.push(body);
    if (!body.reason) return json(route, 400, { code: "invalid_request", message: "reason required", requestId: "r-400", retryable: false, reason: "reason_required" });
    return route.fallback();
  });
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  const reason = detail.getByLabel("Why mark it paid? (how it was paid)");
  await expect(reason).toBeVisible();
  await expect(detail.getByTestId("payout-paid-reason-fleet")).toContainText("This driver is no longer in the fleet Taxi Nord AB and has money earned there. If you paid the fleet outside Movera, write how.");
  await expect(detail.getByRole("button", { name: "Mark as paid" })).toBeDisabled();
  await reason.fill("Paid to Taxi Nord AB by bank on 22 Dec");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect.poll(() => bodies).toEqual([{ reason: "Paid to Taxi Nord AB by bank on 22 Dec" }]);
});

test("a company payout of a driver still in that company: Mark as paid as for a driver's (no reason asked)", async ({ page }) => {
  const state = await fakeTripServer(page, FINANCE);
  state.payouts[0] = { ...state.payouts[0]!, ...COMPANY };
  await signIn(page);
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  await expect(detail.getByTestId("payout-member-lines")).toBeVisible();
  await expect(detail.getByLabel("Why mark it paid? (how it was paid)")).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Mark as paid" })).toBeEnabled();
});

// L's NO on b3aa493a: release 1 makes one company payout per member, so the row must name BOTH the member and the company.
// The server's real answer shape (contract 0.18.254 Payout: driverId = the member, payee { kind, fleetId, name }, one memberLines row).
test("release 1, the server's real answer: two members of one company are two rows, each with the driver's name and the company", async ({ page }) => {
  const state = await fakeTripServer(page, FINANCE);
  const real = (payoutId: string, driverId: string, driverName: string, amountMinor: number) => ({ ...state.payouts[0]!, payoutId, driverId, driverName, amount: { amountMinor, currency: "SEK" }, payee: { kind: "company", fleetId: "F1", name: "Taxi Nord AB" }, memberLines: [{ driverId, driverName, amount: { amountMinor, currency: "SEK" }, tripCount: 2 }] });
  state.payouts.splice(0, state.payouts.length, real("PY1", "D1001", "Anna Berg", 41600), real("PY2", "D1002", "Erik Lund", 20000));
  await signIn(page);
  await page.goto("/payouts");
  for (const [id, name] of [["PY1", "Anna Berg"], ["PY2", "Erik Lund"]] as const) {
    const row = page.getByTestId("live-payout-list").locator(`tr[data-payout=${id}]`);
    await expect(row).toContainText(name);
    await expect(row).toContainText("Company: Taxi Nord AB");
  }
  await expect(page.getByTestId("live-payout-detail").locator("h3")).toContainText("Anna Berg");
  await expect(page.getByTestId("live-payout-detail").locator("h3")).toContainText("Company: Taxi Nord AB");
});
