import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/**
 * Fable 2 D/E, driver page › Weekly payouts (contract.json#driverPayoutDetails) against the faked server:
 * D: cash he already has and his carried / last week's debt are taken off the payout: shown with a minus.
 * E: an adjustment saved with "Add or take money" goes into the NEXT payout (payoutId null until the payout run): the
 *    driver view shows it at once under "Next payout", while GET /admin/payouts does not list it yet.
 */
const FINANCE_ADMIN = { permissions: [...ADMIN.permissions, "finance.read", "finance.edit"] };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

const PAYOUT = {
  payoutId: "po_1", driverId: "D1001", zoneId: "Z001", amount: SEK(85000), status: "paid", periodStart: "2026-12-01T00:00:00Z", periodEnd: "2026-12-08T00:00:00Z", paidAt: "2026-12-09T08:00:00Z",
  breakdown: { rides: SEK(100000), tips: SEK(5000), ridesAndTips: SEK(105000), cashReceived: SEK(12000), debt: { amount: SEK(-8000), state: "fromLastWeek" }, moveraGets: SEK(20000) },
  adjustments: [],
};

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: FINANCE_ADMIN });
  const posts: unknown[] = [];
  await page.route(`${API}/api/v1/admin/payouts?**`, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : json(route, 200, { items: [PAYOUT], nextCursor: null })));
  await page.route(`${API}/api/v1/admin/drivers/D1001/payout-adjustments`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = route.request().postDataJSON() as { type: string; amount: { amountMinor: number; currency: string }; reason: string };
    posts.push(body);
    return json(route, 201, { adjustmentId: "adj_1", type: body.type, label: body.reason, amount: body.amount, createdAt: "2026-12-15T10:00:00Z", payoutId: null });
  });
  await signIn(page);
  await page.goto("/drivers/D1001");
  const box = page.getByTestId("driver-payouts");
  const table = box.getByTestId("driver-payouts-table");
  await expect(table).toBeVisible();
  return { posts, box, table };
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
