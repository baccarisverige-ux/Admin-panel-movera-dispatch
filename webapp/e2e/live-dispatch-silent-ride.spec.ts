import { expect, test } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** Contract v0.18.303 (silentOnRide.settings): the switch is on the Dispatch card "Set offline without position", off by default; its minutes come with it. */
test("the silent ride switch is shown, off by default, with 3 minutes when it is on", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] } });
  await fakeSettings(page);
  await signIn(page, "Dashboard");
  await page.goto("/dispatch?zone=Z001&tab=radar");
  const row = page.locator(".dx-row", { hasText: "Tell staff and the rider when the phone is silent before pickup" });
  await expect(row.getByRole("switch")).not.toBeChecked();
  await expect(row.getByText("Minutes without position before pickup")).toHaveCount(0);
  await row.locator(".dx-switch").click();
  await expect(row.getByRole("switch")).toBeChecked();
  await expect(row.getByLabel("Minutes without position before pickup").first()).toHaveValue("3");
});
