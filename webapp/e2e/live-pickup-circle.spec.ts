import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Fable 2 M11 (contract.json#pickupLock.adminRead / radius.useStandard, configDocs.keptKeys.pricing): Pricing › Fees
 * "Set pickup circle" with "Follow country", against the faked server. A pricing publish sends pickupLock only when the
 * admin changed it: the served { meters, source } is never sent back (it made an inherited country value the zone's own).
 */

const PRICING_ADMIN = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "pricing.read", "pricing.edit", "pricing.publish"] };

async function open(page: Page, lock: { meters: number; source: string }) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PRICING_ADMIN, trips: [] as never });
  const settings = await fakeSettings(page);
  const entry = settings.docs.get("pricing:Z002")!;
  settings.docs.set("pricing:Z002", { ...entry, document: { ...entry.document, pickupLock: lock } });
  await signIn(page, "Dashboard");
  await page.goto("/pricing?zone=Z002&tab=fees");
  const card = page.getByTestId("pickup-lock");
  await expect(card).toBeVisible();
  return { settings, card };
}

async function publish(page: Page) {
  await page.getByRole("button", { name: "Publish changes" }).click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel("Reason", { exact: true });
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: "Confirm" }).click();
}

const pricingPuts = (sent: { method: string; path: string; body: Record<string, unknown> | null }[]) => sent.filter((s) => s.method === "PUT" && s.path.startsWith("/api/v1/admin/config/pricing")).map((s) => s.body!);

test("M11: a zone that follows the country shows its value; an untouched publish sends no pickupLock", async ({ page }) => {
  const { settings, card } = await open(page, { meters: 150, source: "standard" });
  await expect(card.getByRole("checkbox", { name: "Follow country" })).toBeChecked();
  await expect(card.getByTestId("pickup-lock-follows")).toHaveText("This zone follows the country: 150 m.");
  await page.getByLabel("Shortest trip").fill("100");
  await publish(page);
  await expect.poll(() => pricingPuts(settings.sent).length).toBe(1);
  const [body] = pricingPuts(settings.sent);
  expect("pickupLock" in (body!["document"] as Record<string, unknown>)).toBe(false);
  expect(body!["removeKeys"]).toBeUndefined();
});

test("M11: the circle control round-trips: the zone's own value is sent as { meters } only", async ({ page }) => {
  const { settings, card } = await open(page, { meters: 150, source: "standard" });
  await card.locator("label.mini-switch").click();
  await expect(card.getByRole("checkbox", { name: "Follow country" })).not.toBeChecked();
  await card.getByLabel("Set pickup circle").fill("200");
  await publish(page);
  await expect.poll(() => pricingPuts(settings.sent).length).toBe(1);
  const [body] = pricingPuts(settings.sent);
  expect((body!["document"] as Record<string, unknown>)["pickupLock"]).toEqual({ meters: 200 });
  expect(body!["removeKeys"]).toBeUndefined();
});

test("M11: Follow country on a zone with its own value sends no pickupLock and removeKeys [\"pickupLock\"]", async ({ page }) => {
  const { settings, card } = await open(page, { meters: 500, source: "own" });
  await expect(card.getByLabel("Set pickup circle")).toHaveValue("500");
  await card.locator("label.mini-switch").click();
  await expect(card.getByRole("checkbox", { name: "Follow country" })).toBeChecked();
  await expect(card.getByTestId("pickup-lock-follows")).toHaveText("This zone will follow the country after you publish.");
  await publish(page);
  await expect.poll(() => pricingPuts(settings.sent).length).toBe(1);
  const [body] = pricingPuts(settings.sent);
  expect("pickupLock" in (body!["document"] as Record<string, unknown>)).toBe(false);
  expect(body!["removeKeys"]).toEqual(["pickupLock"]);
});

test("B: a zone that types its country's own value (150) sends no pickupLock: it keeps following the country", async ({ page }) => {
  const { settings, card } = await open(page, { meters: 150, source: "standard" });
  await card.locator("label.mini-switch").click();
  await card.getByLabel("Set pickup circle").fill("400");
  await card.getByLabel("Set pickup circle").fill("150");
  await page.getByLabel("Shortest trip").fill("100");
  await publish(page);
  await expect.poll(() => pricingPuts(settings.sent).length).toBe(1);
  const [body] = pricingPuts(settings.sent);
  expect("pickupLock" in (body!["document"] as Record<string, unknown>)).toBe(false);
  expect(body!["removeKeys"]).toBeUndefined();
});

test("M11: the country Standard has the circle without Follow country", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PRICING_ADMIN, trips: [] as never });
  const settings = await fakeSettings(page);
  const entry = settings.docs.get("pricing:standard-SE")!;
  settings.docs.set("pricing:standard-SE", { ...entry, document: { ...entry.document, pickupLock: { meters: 300, source: "default" } } });
  await signIn(page, "Dashboard");
  await page.goto("/pricing?scope=all,standard-SE&zone=standard-SE&tab=fees");
  const card = page.getByTestId("pickup-lock");
  await expect(card.getByLabel("Set pickup circle")).toHaveValue("300");
  await expect(card.getByRole("checkbox", { name: "Follow country" })).toHaveCount(0);
});
