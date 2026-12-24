import { expect, test } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * Page job (owner 2026-12-23 19:28), find 3: a role the panel does not know (a newer server adds one to AdminRole)
 * crashed the whole panel at sign-in ("Something went wrong in the panel."). The panel must still open with the
 * permissions the server sent; only role-based extras are off.
 */
test("an unknown admin role from a newer server: the panel opens, no crash", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fakeTripServer(page, { admin: { role: "night_desk" as never, permissions: ["overview.read", "trips.read"] } });
  await signIn(page);
  await expect(page.getByTestId("admin-render-error")).toHaveCount(0);
  await page.getByRole("link", { name: "Trips", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Trips" })).toBeVisible();
  expect(errors).toEqual([]);
});
