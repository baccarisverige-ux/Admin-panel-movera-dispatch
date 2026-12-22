import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Job 32, Ride Check on live (contract v0.18.233), against a faked server: the four row switches come back as saved
 * after a reload, "Possible crash" is not active and has no switch, 15 minutes / 5 000 m are the defaults, and an
 * older server is not sent more than 5 000 m. RIDE_CHECK_SHOTS=1 writes the screenshots.
 */
const SAFETY = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit", "incidents.read", "safety.edit"] };
const SHOTS = process.env["RIDE_CHECK_SHOTS"] === "1";

async function open(page: Page, contract: string, rideCheck: Record<string, unknown> | undefined, language?: { button: RegExp; code: string }) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: SAFETY });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract }) }));
  const driver = settings.docs.get("driver_app_config:Z002")!;
  const document = { ...driver.document };
  if (rideCheck) document["rideCheck"] = rideCheck;
  else delete document["rideCheck"];
  settings.docs.set("driver_app_config:Z002", { ...driver, document });
  await signIn(page, "Dashboard");
  if (language) {
    await page.getByTestId("language-quick-switch").getByRole("button", { name: language.button }).click();
    // The choice is stored once its dictionary is loaded: leaving the page before that keeps English.
    await expect(page.locator("html")).toHaveAttribute("lang", language.code);
  }
  await page.goto("/dispatch?zone=Z002&tab=safety");
  return { settings, card: page.getByRole("region", { name: "Ride check", exact: true }) };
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

const NAMES = { farCheckOn: "Finished far from drop-off on", stopCheckOn: "Unexpected long stop on", routeCheckOn: "Off the route on", longerCheckOn: "Longer than expected on" } as const;

test("the four switches come back as saved after a reload; the crash row has no switch", async ({ page }) => {
  // The zone has the old names saved as off: they are not read.
  const { settings, card } = await open(page, "0.18.233", { on: true, farOn: false, stopOn: false, routeOn: false, longerOn: true, crashOn: true });
  await expect(card.getByLabel(NAMES.farCheckOn)).toBeChecked();
  await expect(card.getByLabel(NAMES.stopCheckOn)).toBeChecked();
  await expect(card.getByLabel(NAMES.routeCheckOn)).toBeChecked();
  await expect(card.getByLabel(NAMES.longerCheckOn)).not.toBeChecked();
  await expect(card.getByLabel("Long stop", { exact: true })).toHaveValue("15");
  await expect(card.getByLabel("Ended far from the drop-off", { exact: true })).toHaveValue(/^5\s?000$/);

  const crash = card.locator(".dx-row", { hasText: "Possible crash" });
  await expect(crash).toContainText("Possible crash");
  await expect(crash).toContainText("Not active yet");
  await expect(crash).not.toContainText("112");
  await expect(crash.getByRole("switch")).toHaveCount(0);
  await expect(card.getByLabel("Possible crash on")).toHaveCount(0);
  if (SHOTS) await card.screenshot({ path: "e2e/ride-check/screenshots/before-change.png" });

  await card.getByLabel(NAMES.farCheckOn).uncheck();
  await card.getByLabel(NAMES.stopCheckOn).uncheck();
  await card.getByLabel(NAMES.routeCheckOn).uncheck();
  await card.getByLabel(NAMES.longerCheckOn).check();
  await publish(page);
  await expect.poll(() => (settings.docs.get("driver_app_config:Z002")!.document["rideCheck"] as Record<string, unknown>)["stopCheckOn"]).toBe(false);
  expect(settings.docs.get("driver_app_config:Z002")!.document["rideCheck"]).toMatchObject({ farCheckOn: false, stopCheckOn: false, routeCheckOn: false, longerCheckOn: true });

  await page.reload();
  await expect(card.getByLabel(NAMES.longerCheckOn)).toBeChecked();
  await expect(card.getByLabel(NAMES.farCheckOn)).not.toBeChecked();
  await expect(card.getByLabel(NAMES.stopCheckOn)).not.toBeChecked();
  await expect(card.getByLabel(NAMES.routeCheckOn)).not.toBeChecked();
  if (SHOTS) await card.screenshot({ path: "e2e/ride-check/screenshots/after-reload.png" });
});

test("20 000 m: a new server gets it, an older one does not and the page says so", async ({ page }) => {
  const { settings, card } = await open(page, "0.18.230", { on: true, stopMinutes: 2, endFarMeters: 500 });
  const far = card.getByLabel("Ended far from the drop-off", { exact: true });
  await expect(far).toHaveValue("500");
  await far.fill("20000");
  await publish(page);
  await expect(page.getByText("the server must be updated before you can save more than 5 000 m", { exact: false }).first()).toBeVisible();
  // The page is free again after the refusal, with the change still there to correct.
  await expect(page.getByRole("region", { name: "Publish" }).getByRole("button", { name: "Publish now" })).toBeEnabled();
  await expect(page.getByText("Please wait")).toHaveCount(0);
  await expect(far).toHaveValue(/^20\s?000$/);
  if (SHOTS) await page.screenshot({ path: "e2e/ride-check/screenshots/older-server.png" });
  expect(settings.sent.filter((call) => call.method !== "GET")).toEqual([]);
});

test("20 000 m is saved on a new server and is there after a reload", async ({ page }) => {
  const { settings, card } = await open(page, "0.18.233", { on: true, stopMinutes: 2, endFarMeters: 500 });
  const far = card.getByLabel("Ended far from the drop-off", { exact: true });
  await far.fill("20000");
  await publish(page);
  await expect.poll(() => (settings.docs.get("driver_app_config:Z002")!.document["rideCheck"] as Record<string, unknown>)["endFarMeters"]).toBe(20000);
  await page.reload();
  await expect(far).toHaveValue(/^20\s?000$/);
});

for (const locale of ["sv", "fr"] as const) {
  test(`the card in ${locale}, on a phone`, async ({ page }) => {
    await open(page, "0.18.233", undefined, { button: locale === "sv" ? /Svenska/ : /Français/, code: locale });
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await page.setViewportSize({ width: 390, height: 844 });
    const crash = page.locator(".dx-row", { hasText: locale === "sv" ? "Möjlig krock" : "Accident possible" });
    await expect(crash).toContainText(locale === "sv" ? "Inte aktiv än" : "Pas encore actif");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (SHOTS) await page.locator(".dx-card", { has: crash }).screenshot({ path: `e2e/ride-check/screenshots/phone-${locale}.png` });
  });
}
