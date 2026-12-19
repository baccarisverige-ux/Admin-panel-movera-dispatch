import { expect, test, type Page } from "@playwright/test";

/**
 * v0.18.229 P2 step K3 (contract.json#appPaymentMethods; owner order 2026-12-16), demo build: Settings › Pay in the app.
 * The real default state: Klarna, Revolut Pay and Link all OFF and locked with their true reason (no server here: the
 * contract's support and readiness tables, all not ready). The approval wait (seconds) is editable while every method is
 * locked, with the server's own range and text.
 */
async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill("nora@movera.se");
  await page.getByLabel("Password").fill("movera");
  await page.getByLabel("6-digit code").fill("123456");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("link", { name: "Settings", exact: true })).toBeVisible();
}

test("all locked: Klarna and Link not ready in Sweden, Revolut Pay not offered in Sweden; every switch OFF and disabled", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  const panel = page.getByTestId("pay-in-app");
  await expect(panel.getByRole("heading")).toHaveText("Pay in the app · Sweden");
  for (const [method, name] of [["klarna", "Klarna"], ["revolut_pay", "Revolut Pay"], ["link", "Link"]] as const) {
    const toggle = panel.getByRole("switch", { name: `${name} in Sweden` });
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeDisabled();
    await expect(panel.getByTestId(`pay-in-app-lock-${method}`)).toHaveText(method === "revolut_pay" ? "Not offered in Sweden: the payment company does not offer this method here." : "Not ready: the payment test for this method has not been done.");
  }
});

test("the approval wait: 120 s = 2 min by default, editable while locked; outside 30-600 or not whole = the server's text, no save", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  const wait = page.getByTestId("pay-in-app-wait");
  const input = wait.getByTestId("pay-in-app-wait-input");
  const save = wait.getByRole("button", { name: "Save the time to approve" });
  await expect(input).toHaveValue("120");
  await expect(wait.getByTestId("pay-in-app-wait-minutes")).toHaveText("= 2 min");
  await expect(input).toBeEnabled();
  await expect(save).toBeDisabled();
  for (const bad of ["29", "601", "45.5"]) {
    await input.fill(bad);
    await expect(wait.getByTestId("pay-in-app-wait-problem")).toHaveText("The wait for approval must be from 30 seconds to 10 minutes.");
    await expect(save).toBeDisabled();
  }
  await input.fill("90");
  await expect(wait.getByTestId("pay-in-app-wait-problem")).toHaveCount(0);
  await expect(wait.getByTestId("pay-in-app-wait-minutes")).toHaveText("= 1 min 30 s");
  await save.click();
  await expect(page.getByTestId("pay-in-app").getByRole("status")).toHaveText("Saved: 90 seconds to approve in Sweden.");
  await expect(input).toHaveValue("90");
  await expect(save).toBeDisabled();
});
