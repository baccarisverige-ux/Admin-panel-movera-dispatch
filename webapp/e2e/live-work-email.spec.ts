import { expect, test } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * Payment screens D-5 (owner pictures 9a–9g): the rider page shows the Business work e-mail for receipts read only,
 * exactly as the server sends it (masked for this admin here); Not verified when the rider has none; nothing at all
 * on an older server without the route or on an error, and the rest of the page is unchanged.
 */
test("D-5: Work e-mail Verified with the masked address as sent", async ({ page }) => {
  await fakeTripServer(page, { workEmails: { R501: { riderId: "R501", status: "verified", email: "a•••@company.se", verifiedAt: "2026-12-16T12:00:00Z", sensitiveMasked: true } } });
  await signIn(page);
  await page.goto("/riders/R501");
  const row = page.getByTestId("rider-work-email");
  await expect(row).toContainText("Work e-mail");
  await expect(page.getByTestId("rider-work-email-value")).toHaveText("a•••@company.se");
  await expect(row.locator("[data-verified]")).toHaveText("Verified");
});

test("D-5: Not verified when the rider has no work e-mail", async ({ page }) => {
  await fakeTripServer(page, { workEmails: { R501: { riderId: "R501", status: "none", email: null, verifiedAt: null } } });
  await signIn(page);
  await page.goto("/riders/R501");
  await expect(page.getByTestId("rider-work-email").locator("[data-verified]")).toHaveText("Not verified");
  await expect(page.getByTestId("rider-work-email-value")).toHaveCount(0);
});

for (const [name, init] of [["an older server without the route", {}], ["a 403 for this role", { workEmails: { R501: 403 } }], ["a server error", { workEmails: { R501: 500 } }]] as const) {
  test(`D-5: no row and the page still works with ${name}`, async ({ page }) => {
    await fakeTripServer(page, init);
    await signIn(page);
    await page.goto("/riders/R501");
    await expect(page.getByRole("heading", { level: 2, name: "Ida" })).toBeVisible();
    await expect(page.getByTestId("rider-ride-profile")).toBeVisible();
    await expect(page.getByTestId("rider-work-email")).toHaveCount(0);
  });
}
