import { expect, test, type Page } from "@playwright/test";
import { API, fakeTripServer, signIn } from "./live-fake";

/**
 * Finance › Driver income (year), contract v0.18.287 (driverIncomeYear.payee): a payee with money the server could not
 * place with proof has a mark, the numbers and its drivers; the top of the page counts them. INCOME_CHECK_SHOTS=<dir>
 * saves the pictures.
 */
const SHOTS = process.env["INCOME_CHECK_SHOTS"];
const FIELDS = ["grossFares", "tips", "bonuses", "adjustments", "pickupPay", "feeShare", "moveraCommission", "moveraFees", "netEarnings", "cashCollectedByDriver", "paidOutByMovera"];
const totals = (rides: number) => ({ rides, ...Object.fromEntries(FIELDS.map((field) => [field, { amountMinor: rides * 1000, currency: "SEK" }])) });
const payee = (payeeId: string, name: string, kind: string, extra = {}) => ({ kind, payeeId, name, orgNumber: null, address: null, country: "SE", currency: "SEK", bank: null, driverIds: ["D1001", "D1002"], quarters: [{ quarter: 1, ...totals(4) }], ...totals(4), ...extra });
const marked = payee("F1", "Example Taxi AB", "company", { unstampedCheck: { entries: 7, payouts: 1, driverIds: ["D1001", "D1002"] } });

async function open(page: Page, items: unknown[], nextCursor: string | null, language = "en", home = "Dashboard") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language } });
  await page.route(`${API}/api/v1/admin/finance/driver-income?**`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": route.request().headers()["origin"] ?? "*", "access-control-allow-credentials": "true", "content-type": "application/json" }, body: JSON.stringify({ year: 2025, detail: "quarter", items, nextCursor, generatedAt: "2026-12-01T10:00:00Z" }) }));
  await signIn(page, home);
  await page.goto("/driver-income");
  await expect(page.getByTestId("driver-income-payees")).toBeVisible();
}

for (const [language, home, count, line] of [
  ["en", "Dashboard", "Payees to check by hand so far: 1. Load more to see the rest.", "Not placed with proof: earning lines 7, payouts 1. Check these drivers by hand:"],
  ["sv", "Kontrollpanel", "Mottagare att kontrollera för hand hittills: 1. Ladda fler för att se resten.", "Inte placerat med säkerhet: intäktsrader 7, utbetalningar 1. Kontrollera de här förarna för hand:"],
  ["fr", "Tableau de bord", "Bénéficiaires à vérifier à la main jusqu’ici : 1. Chargez-en plus pour voir le reste.", "Non attribué avec certitude : lignes de revenus 7, paiements 1. Vérifiez ces chauffeurs à la main :"],
] as const) {
  test(`${language}: a payee to check by hand has its mark, numbers and drivers`, async ({ page }) => {
    await open(page, [marked, payee("D1003", "Sam Test", "driver")], "next", language, home);
    if (SHOTS) await page.getByTestId("live-driver-income").screenshot({ path: `${SHOTS}/income-${language}.png` });
    const mark = page.getByTestId("driver-income-check");
    await expect(mark).toHaveCount(1);
    await expect(mark).toContainText(line);
    await expect(mark.getByRole("link", { name: "D1002" })).toHaveAttribute("href", "/drivers/D1002");
    await expect(page.getByTestId("driver-income-check-count")).toHaveText(count);
    // The opened payee carries the same mark.
    await page.getByRole("button", { name: "Example Taxi AB" }).click();
    await expect(page.getByTestId("driver-income-payee").getByTestId("driver-income-check")).toContainText(line);
  });
}

test("no mark, and no count, when the server sends none", async ({ page }) => {
  await open(page, [payee("D1003", "Sam Test", "driver")], null);
  await expect(page.getByTestId("driver-income-check")).toHaveCount(0);
  await expect(page.getByTestId("driver-income-check-count")).toHaveCount(0);
});
