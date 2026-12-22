import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Job 21, the long ride settings on live (contract v0.18.236), against a faked server: what a Super admin saves is
 * there after a reload, another role can only read, and an older server is sent nothing.
 */
const RIGHTS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };

async function open(page: Page, contract: string, role: "super" | "ops" = "super") {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: { ...RIGHTS, role } });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract }) }));
  await signIn(page, "Dashboard");
  await page.goto("/dispatch?zone=Z002&tab=rides");
  return { settings, card: page.getByRole("region", { name: "Long ride", exact: true }), stored: () => settings.docs.get("driver_app_config:Z002")!.document["longRide"] };
}

async function publish(page: Page) {
  const bar = page.getByRole("region", { name: "Publish" });
  await bar.getByRole("button", { name: "See changes" }).click();
  await bar.getByRole("button", { name: "Publish now" }).click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.count()) && (await reason.evaluate((node) => node.tagName)) === "SELECT" && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
}

test("off by default; measure only with other numbers is there after a reload", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.243");
  await expect(card.getByRole("radio", { name: "Off" })).toBeChecked();
  await expect(card.getByLabel("Minutes longer", { exact: true })).toHaveValue("35");
  await expect(card.getByLabel("Kilometres longer", { exact: true })).toHaveValue("10");
  await card.getByRole("radio", { name: "Measure only" }).check();
  await card.getByLabel("Minutes longer", { exact: true }).fill("45");
  await card.getByLabel("Kilometres longer on").uncheck();
  await publish(page);
  await expect.poll(stored).toMatchObject({ mode: "measure", extraMinutes: 45, extraKm: null });
  await page.reload();
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeChecked();
  await expect(card.getByLabel("Minutes longer", { exact: true })).toHaveValue("45");
  await expect(card.getByLabel("Kilometres longer on")).not.toBeChecked();
});

test("Operations sees the settings but cannot change them", async ({ page }) => {
  const { card } = await open(page, "0.18.243", "ops");
  await expect(card).toContainText("Only a Super admin can change this");
  await expect(card.getByRole("radio", { name: "Measure only" })).toBeDisabled();
  await expect(card.getByLabel("Minutes longer", { exact: true })).toBeDisabled();
});

test("an older server is sent nothing and the page says so", async ({ page }) => {
  const { settings, card } = await open(page, "0.18.233");
  await card.getByRole("radio", { name: "Measure only" }).check();
  await publish(page);
  await expect(page.getByText("Long ride: the server must be updated", { exact: false }).first()).toBeVisible();
  expect(settings.sent.filter((call) => call.method !== "GET")).toEqual([]);
});
