import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Owner decision 180, Rule 0 (leading 11:30; contract 0.18.257, D's names): Dispatch › Safety of a zone gets
 * "Way to walk to the pickup" (RiderAppConfig.walkToPickup { on, maxMeters 100–5000 }, default on, 2000 m) and
 * "Top-rated drivers row" (RiderAppConfig.topRatedRow { on }, default on). Read from the rider document (absent = the
 * default), published back into it.
 */
const PERMS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };

async function open(page: Page, rider: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PERMS });
  const settings = await fakeSettings(page);
  const doc = settings.docs.get("rider_app_config:Z002")!;
  const riderDoc = { ...doc.document, ...rider };
  settings.docs.set("rider_app_config:Z002", { ...doc, document: riderDoc, live: riderDoc });
  await signIn(page, "Dashboard");
  await page.goto("/dispatch?zone=Z002&tab=safety");
  return settings;
}
async function publish(page: Page) {
  await page.getByRole("region", { name: "Publish" }).getByRole("button", { name: "Publish now" }).click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.evaluate((node) => node.tagName)) === "SELECT" && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
}
const riderPut = (settings: Awaited<ReturnType<typeof fakeSettings>>) => settings.sent.find((s) => s.method === "PUT" && s.path.endsWith("/admin/config/rider_app_config") && s.body!["zoneId"] === "Z002");

test("an older server (no fields): both on, 2000 m, each with its help text", async ({ page }) => {
  await open(page);
  const walk = page.getByRole("region", { name: "Way to walk to the pickup" });
  await expect(walk.getByLabel("Show the way to walk to the pickup on")).toBeChecked();
  await expect(walk.getByLabel("Longest walk to the pickup")).toHaveValue("2000");
  await expect(walk.getByLabel("Longest walk to the pickup")).toHaveAttribute("min", "100");
  await expect(walk.getByLabel("Longest walk to the pickup")).toHaveAttribute("max", "5000");
  await expect(walk).toContainText("When the rider stands away from a saved pickup, the map shows the way to walk there and the minutes.");
  const top = page.getByRole("region", { name: "Top-rated drivers row" });
  await expect(top.getByLabel("Show the top-rated drivers row on")).toBeChecked();
  await expect(top).toContainText("Off: the rider app hides the row and its page.");
});

test("read from the server, changed and published into the rider document only", async ({ page }) => {
  const settings = await open(page, { walkToPickup: { on: true, maxMeters: 1500 }, topRatedRow: { on: true } });
  const walk = page.getByRole("region", { name: "Way to walk to the pickup" });
  await expect(walk.getByLabel("Longest walk to the pickup")).toHaveValue("1500");
  await walk.getByLabel("Longest walk to the pickup").fill("800");
  await page.getByRole("region", { name: "Top-rated drivers row" }).getByLabel("Show the top-rated drivers row on").locator("xpath=ancestor::label[1]").click();
  await publish(page);
  await expect.poll(() => Boolean(riderPut(settings))).toBe(true);
  const doc = riderPut(settings)!.body!["document"] as Record<string, unknown>;
  expect(doc["walkToPickup"]).toEqual({ on: true, maxMeters: 800 });
  expect(doc["topRatedRow"]).toEqual({ on: false });
});

test("way to walk off: the distance is locked; a distance out of 100–5000 says the limit", async ({ page }) => {
  await open(page, { walkToPickup: { on: false, maxMeters: 2000 } });
  const walk = page.getByRole("region", { name: "Way to walk to the pickup" });
  await expect(walk.getByLabel("Show the way to walk to the pickup on")).not.toBeChecked();
  await expect(walk.getByLabel("Longest walk to the pickup")).toBeDisabled();
  await walk.getByLabel("Show the way to walk to the pickup on").locator("xpath=ancestor::label[1]").click();
  await walk.getByLabel("Longest walk to the pickup").fill("6000");
  // The shared number field checks 100–5000 itself: the box is marked wrong and says so; the value is not taken.
  await expect(walk.getByLabel("Longest walk to the pickup")).toHaveAttribute("aria-invalid", "true");
  await expect(walk.locator(".num-field-error")).toBeVisible();
});
