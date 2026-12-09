import { expect, test } from "@playwright/test";
import { ADMIN, COMPLETED_TRIP, PAYOUTS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.209 (contract.json#moveraCredit; Lane B job 1 step A-3; approved mockup Rules plan/mockups/lane-b-admin-ledger.png):
 * Payouts › Movera discount credit (ONE switch for the country picked at the top, default OFF, asks first) and the
 * Earnings ledger of the picked payout (full price, cash collected, Movera credit, driver earns; the week's balance).
 * CREDIT_SHOTS=<dir> saves the review screenshots.
 */
const SHOTS = process.env.CREDIT_SHOTS;
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const ALL = { admin: { permissions: [...ADMIN.permissions, "finance.edit", "settings.read", "settings.edit", "settings.publish"] } };

async function creditServer(page: Parameters<typeof fakeTripServer>[0]) {
  const trips = [
    { ...COMPLETED_TRIP, tripId: "48213", paymentMethod: "cash", fare: SEK(25000), driverEarnings: SEK(25000), moveraCredit: SEK(5000) },
    { ...COMPLETED_TRIP, tripId: "48207", paymentMethod: "cash", fare: SEK(18000), driverEarnings: SEK(18000) },
  ];
  const payout = { ...PAYOUTS[0]!, payoutId: "PY50", driverName: "A. Karlsson", amount: SEK(5000), status: "paid", paidAt: "2026-12-15T08:00:00Z", periodStart: "2026-12-07T23:00:00Z", periodEnd: "2026-12-14T23:00:00Z",
    lines: [{ code: "trips", amount: SEK(438000), count: 30 }, { code: "cash_collected", amount: SEK(-438000) }, { code: "movera_credit", amount: SEK(5000) }] };
  await fakeTripServer(page, { ...(ALL as object), trips, payouts: [payout] } as never);
  return fakeSettings(page);
}

test("the credit switch: OFF by default for the country at the top, asks first, saves only moveraCredit of that country", async ({ page }) => {
  const settings = await creditServer(page);
  await signIn(page);
  await page.goto("/payouts");
  const card = page.getByTestId("live-movera-credit");
  await expect(card).toContainText("Movera discount credit · Sweden");
  const toggle = card.getByTestId("movera-credit-switch");
  await expect(toggle).not.toBeChecked();
  await expect(card.getByTestId("movera-credit-pay-in-car")).toHaveText("Pay in car always works, whatever this switch says.");
  await expect(card.locator("select")).toHaveCount(0);
  if (SHOTS) await card.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-credit-switch-off.png` });
  await toggle.click();
  const dialog = page.getByTestId("movera-credit-dialog");
  await expect(dialog).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-credit-confirm.png` });
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(card.getByRole("status")).toHaveText("Movera discount credit is ON in Sweden.");
  await expect(toggle).toBeChecked();
  const doc = settings.docs.get("country_rules:standard-SE")!.document;
  expect(doc["moveraCredit"]).toEqual({ enabled: true });
  expect((doc["tips"] as unknown[]).length).toBe(3);
  expect(settings.docs.get("country_rules:Z002")!.document["moveraCredit"]).toBeUndefined();
});

test("the earnings ledger: each trip with full price, cash collected and Movera credit; the week's balance from the payout", async ({ page }) => {
  await creditServer(page);
  await signIn(page);
  await page.goto("/payouts");
  const ledger = page.getByTestId("live-credit-ledger");
  const first = ledger.locator("tr[data-trip='48213']");
  await expect(first).toContainText("250");
  await expect(first).toContainText("200");
  await expect(first.locator("td[data-credit]")).toContainText("+50");
  await expect(ledger.locator("tr[data-trip='48207'] td[data-credit]")).toHaveAttribute("data-credit", "0");
  const balance = ledger.getByTestId("credit-ledger-balance");
  await expect(balance.locator("[data-line='collected']")).toContainText("4 380");
  await expect(balance.locator("[data-line='movera_credit']")).toContainText("+50");
  await expect(balance.locator("[data-line='payout']")).toContainText("Weekly payout to driver (credit paid out)");
  await expect(page.getByTestId("live-payout-detail")).toBeVisible();
  if (SHOTS) await ledger.scrollIntoViewIfNeeded();
  if (SHOTS) await ledger.screenshot({ path: `${SHOTS}/3-earnings-ledger.png` });
});
