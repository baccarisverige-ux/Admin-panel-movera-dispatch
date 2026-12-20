import { expect, test } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * Payment screens D-1 (P2b foundations): the rider page shows the rider's default payment method per profile, read only,
 * under Work e-mail: "Default payment: Personal <method> · Business <method>"; nothing at all on an older server
 * without the route or on an error, and the rest of the page is unchanged.
 */
test("D-1: Default payment names both profiles, under Work e-mail", async ({ page }) => {
  await fakeTripServer(page, {
    workEmails: { R501: { riderId: "R501", status: "none", email: null, verifiedAt: null } },
    paymentDefaults: { R501: { riderId: "R501", personal: "cash", business: "card" } },
  });
  await signIn(page);
  await page.goto("/riders/R501");
  const row = page.getByTestId("rider-payment-defaults");
  await expect(row).toContainText("Default payment");
  await expect(page.getByTestId("rider-payment-defaults-value")).toHaveText("Personal Pay in car · Business Card");
  // Directly under the Work e-mail row.
  const next = page.getByTestId("rider-work-email").locator("xpath=following-sibling::div[1]");
  await expect(next).toHaveAttribute("data-testid", "rider-payment-defaults");
});

test("D-1: None for a profile with no default", async ({ page }) => {
  await fakeTripServer(page, { paymentDefaults: { R501: { riderId: "R501", personal: "apple_pay", business: null } } });
  await signIn(page);
  await page.goto("/riders/R501");
  await expect(page.getByTestId("rider-payment-defaults-value")).toHaveText("Personal Apple Pay · Business None");
});

for (const [name, init] of [["an older server without the route", {}], ["a 403 for this role", { paymentDefaults: { R501: 403 } }], ["a server error", { paymentDefaults: { R501: 500 } }]] as const) {
  test(`D-1: no row and the page still works with ${name}`, async ({ page }) => {
    await fakeTripServer(page, init);
    await signIn(page);
    await page.goto("/riders/R501");
    await expect(page.getByRole("heading", { level: 2, name: "Ida" })).toBeVisible();
    await expect(page.getByTestId("rider-ride-profile")).toBeVisible();
    await expect(page.getByTestId("rider-payment-defaults")).toHaveCount(0);
  });
}
