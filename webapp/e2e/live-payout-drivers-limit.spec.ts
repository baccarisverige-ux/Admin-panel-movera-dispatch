import { expect, test } from "@playwright/test";
import { ADMIN, DRIVER, fakeTripServer, signIn } from "./live-fake";

/**
 * Order M2 (row L-ADMIN-200-DRIVERS), proof only: Payments › Payouts › "Create payout" reads "/admin/drivers?limit=200"
 * (src/live/LivePayouts.tsx:101) and never follows nextCursor. With 201 drivers on the server, driver 201 is not offered.
 * This test is red on purpose and stays red until the repair (order M2b) follows the cursor.
 */
const FINANCE = { permissions: [...ADMIN.permissions, "finance.read", "finance.edit"] };
const DRIVERS = Array.from({ length: 201 }, (_, i) => ({ ...DRIVER, driverId: `D${5001 + i}`, firstName: "Driver", lastName: String(i + 1), accountStatus: "active" }));

test("M2: Create payout offers driver 201 of 201 (red today: the page reads only the first 200)", async ({ page }) => {
  await fakeTripServer(page, { admin: FINANCE, drivers: DRIVERS as never, pagedLists: true });
  await signIn(page);
  await page.goto("/payouts");
  const choice = page.getByTestId("live-payout-create").getByLabel("Payout driver");
  await expect(choice.locator("option", { hasText: "Driver 1" }).first()).toBeAttached();
  // The first 200 are there: the cut is exactly at the server's page of 200.
  await expect(choice.locator("option", { hasText: "Driver 200" })).toHaveCount(1);
  await expect(choice.locator("option", { hasText: "Driver 201" }), "driver 201 is not offered").toHaveCount(1, { timeout: 5000 });
});
