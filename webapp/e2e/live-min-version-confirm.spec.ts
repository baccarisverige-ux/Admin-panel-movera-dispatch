import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** DEEP-ADMIN-MIN-VERSION-NO-GUARD on the real page: a minimum app version goes live only after a dialog that names old and new. */
const RIGHTS = { language: "en", permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] };
const WARNING = "Phones below this version must update before they can book or go online.";
type Settings = Awaited<ReturnType<typeof fakeSettings>>;
type Min = { android: string | null; ios: string | null };
if (process.env.PW_SHOTS) test.use({ deviceScaleFactor: 2 });
const shot = async (page: Page, name: string) => { if (process.env.PW_SHOTS) await page.screenshot({ path: `${process.env.PW_SHOTS}/${name}.png` }); };
const panel = (page: Page) => page.getByTestId("app-update");
const dialog = (page: Page) => page.locator(".modal.open");
const lines = (page: Page) => dialog(page).getByTestId("command-details").locator("li");
const field = (page: Page, name: string) => panel(page).getByLabel(name, { exact: true });
const save = (page: Page) => panel(page).locator('[data-command="admin.config.publish"]');
const confirm = (page: Page) => dialog(page).getByRole("button", { name: /^Confirm$/ });
const writes = (s: Settings) => s.sent.filter((call) => call.method !== "GET").map((call) => call.path.replace(/^.*\/admin\/config\//, ""));
const min = (s: Settings, key: string) => ((s.docs.get(key)!.live ?? s.docs.get(key)!.document)["appUpdate"] as { minVersion: Min }).minVersion;

async function open(page: Page, scope = "standard-SE"): Promise<Settings> {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: RIGHTS as never });
  const s = await fakeSettings(page);
  for (const doc of ["rider_app_config", "driver_app_config"]) {
    const row = s.docs.get(`${doc}:standard-SE`) ?? s.docs.get(`${doc}:Z002`)!;
    const { zoneId: _zone, ...rest } = row.document;
    void _zone;
    const document = { ...rest, appUpdate: { ...(rest["appUpdate"] as object | undefined), minVersion: { android: "1.0.0", ios: null }, storeUrls: { android: null, ios: null } } };
    s.docs.set(`${doc}:standard-SE`, { ...row, document, live: document });
    // Z001 uses the Standard: it reads the Standard's values.
    s.docs.set(`${doc}:Z001`, { ...s.docs.get(`${doc}:Z001`)!, document });
  }
  await signIn(page, "Dashboard");
  await page.goto("/settings");
  if (scope !== "standard-SE") await panel(page).getByLabel("Where").selectOption(scope);
  await expect(field(page, "Rider app Android minimum")).toHaveValue("1.0.0");
  return s;
}

test("10.0.0 typed for 1.0.0: nothing is sent until the dialog with old and new is confirmed; Cancel keeps the typed value", async ({ page }) => {
  const s = await open(page);
  await field(page, "Rider app Android minimum").fill("10.0.0");
  await save(page).click();
  await page.waitForTimeout(1_000);
  await shot(page, "order11-pressed");
  expect(writes(s)).toEqual([]);
  await expect(lines(page)).toHaveText(["Rider app Android minimum: 1.0.0 → 10.0.0", WARNING]);
  await dialog(page).getByRole("button", { name: /^Cancel$/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(field(page, "Rider app Android minimum")).toHaveValue("10.0.0");
  expect(writes(s)).toEqual([]);

  await field(page, "Rider app Android minimum").fill("1.1.0");
  await save(page).click();
  await expect(lines(page).first()).toHaveText("Rider app Android minimum: 1.0.0 → 1.1.0");
  await expect(dialog(page).getByTestId("where-pick")).toBeVisible();
  await confirm(page).click();
  await expect(panel(page).getByText("Saved. Phones get it with the next settings update.")).toBeVisible();
  expect(writes(s)).toEqual(["rider_app_config", "rider_app_config/publish"]);
  expect(min(s, "rider_app_config:standard-SE")).toEqual({ android: "1.1.0", ios: null });
  // The reason the dialog asked for is kept with the publish.
  expect(s.sent.find((call) => call.path.endsWith("/publish"))?.body).toMatchObject({ note: "Planned change" });
  await expect(dialog(page)).toHaveCount(0);
});

test("two apps and two platforms, one of them off: every one is named, and each app is published once", async ({ page }) => {
  const s = await open(page);
  await field(page, "Rider app Android minimum").fill("");
  await field(page, "Rider app iOS minimum").fill("2.0.0");
  await field(page, "Driver app Android minimum").fill("1.2.0");
  await field(page, "Driver app iOS minimum").fill("1.3.0");
  await save(page).click();
  await expect(lines(page)).toHaveText(["Rider app Android minimum: 1.0.0 → Off", "Rider app iOS minimum: Off → 2.0.0", "Driver app Android minimum: 1.0.0 → 1.2.0", "Driver app iOS minimum: Off → 1.3.0", WARNING]);
  await shot(page, "order11-all");
  await expect(dialog(page).getByTestId("where-pick")).toBeVisible();
  await confirm(page).click();
  await expect(panel(page).getByText("Saved. Phones get it with the next settings update.")).toBeVisible();
  expect(writes(s)).toEqual(["rider_app_config", "rider_app_config/publish", "driver_app_config", "driver_app_config/publish"]);
  expect([min(s, "rider_app_config:standard-SE"), min(s, "driver_app_config:standard-SE")]).toEqual([{ android: null, ios: "2.0.0" }, { android: "1.2.0", ios: "1.3.0" }]);
});

test("only a store link: the same step, without a version or its warning", async ({ page }) => {
  const s = await open(page);
  await field(page, "Driver app iOS store link").fill("https://apps.apple.com/app/example-fake");
  await save(page).click();
  await expect(lines(page)).toHaveText(["Driver app iOS store link: The app's own link → https://apps.apple.com/app/example-fake"]);
  expect(writes(s)).toEqual([]);
  await expect(dialog(page).getByTestId("where-pick")).toBeVisible();
  await confirm(page).click();
  await expect.poll(() => writes(s)).toEqual(["driver_app_config", "driver_app_config/publish"]);
});

test("a zone that uses the Standard: the dialog names the zone, and only the zone gets the new version", async ({ page }) => {
  const s = await open(page, "Z001");
  await field(page, "Rider app Android minimum").fill("1.5.0");
  await save(page).click();
  await expect(dialog(page)).toContainText("stops following the Standard: Stockholm County.");
  await expect(lines(page).first()).toHaveText("Rider app Android minimum: 1.0.0 → 1.5.0");
  expect(writes(s)).toEqual([]);
  await expect(dialog(page).getByTestId("where-pick")).toBeVisible();
  await confirm(page).click();
  await expect.poll(() => s.docs.has("rider_app_config:Z001") && min(s, "rider_app_config:Z001").android).toBe("1.5.0");
  expect(min(s, "rider_app_config:standard-SE").android).toBe("1.0.0");
});

test("a colleague's app settings wait unpublished: after the confirm it is refused with the existing text, and the typed value stays", async ({ page }) => {
  const s = await open(page);
  const row = s.docs.get("rider_app_config:standard-SE")!;
  s.docs.set("rider_app_config:standard-SE", { ...row, version: row.version + 1, document: { ...row.document, paymentMethods: ["card"] } });
  await page.reload();
  await expect(field(page, "Rider app Android minimum")).toHaveValue("1.0.0");
  await field(page, "Rider app Android minimum").fill("1.1.0");
  await save(page).click();
  await expect(dialog(page).getByTestId("where-pick")).toBeVisible();
  await confirm(page).click();
  await expect(panel(page).getByText(/other app settings are saved but not published/)).toBeVisible();
  expect(writes(s)).toEqual([]);
  await expect(field(page, "Rider app Android minimum")).toHaveValue("1.1.0");
});
