import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Job 34, "Coming back to a driver" on live (contract v0.18.241, contract.json#dispatchReoffer), against a faked server:
 * an untouched zone sends nothing, what is saved is there after a reload, an older server is sent nothing.
 * REOFFER_SHOTS=1 writes the screenshots.
 */
const RIGHTS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };
const SHOTS = process.env["REOFFER_SHOTS"] === "1";
// Pictures a person looks at: twice as sharp.
if (SHOTS) test.use({ deviceScaleFactor: 2 });
const shot = (name: string) => `e2e/reoffer/screenshots/${name}.png`;

async function open(page: Page, contract: string, { reoffer = null as Record<string, unknown> | null, zone = "Z002", language = null as { button: RegExp; code: string } | null, patch = {} as Record<string, unknown> } = {}) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: RIGHTS });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract }) }));
  const entry = settings.docs.get(`dispatch:${zone}`)!;
  settings.docs.set(`dispatch:${zone}`, { ...entry, document: { ...entry.document, ...patch, ...(reoffer ? { reoffer } : {}) } });
  await signIn(page, "Dashboard");
  if (language) {
    await page.getByTestId("language-quick-switch").getByRole("button", { name: language.button }).click();
    // The choice is stored once its dictionary is loaded: leaving the page before that keeps English.
    await expect(page.locator("html")).toHaveAttribute("lang", language.code);
  }
  await page.goto(`/dispatch/radar?tab=exclusive&${zone.startsWith("standard-") ? `scope=all,${zone}&` : ""}zone=${zone}`);
  return {
    settings,
    card: page.getByRole("region", { name: "Coming back to a driver", exact: true }),
    stored: (id = zone) => settings.docs.get(`dispatch:${id}`)!.document["reoffer"],
    writes: () => settings.sent.filter((call) => call.method !== "GET"),
  };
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

test("untouched it is as before and is not sent; changed, it is there after a reload", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.241");
  const group = (name: string) => card.getByRole("radiogroup", { name, exact: true });
  await expect(group("After an Exclusive he declined or ignored").getByRole("radio", { name: "Yes" })).toBeChecked();
  await expect(group("After a Radar offer he declined or ignored").getByRole("radio", { name: "Yes" })).toBeChecked();
  await expect(card.getByRole("radio", { name: "As before" })).toBeChecked();
  await expect(card.getByLabel("Other drivers first on")).not.toBeChecked();
  await expect(card.getByLabel("Wait before it comes back on")).not.toBeChecked();
  await expect(card.getByRole("status")).toHaveCount(0);
  if (SHOTS) await card.screenshot({ path: shot("untouched") });

  // Another setting is published: nothing about coming back is sent.
  await page.getByLabel("Exclusive drivers", { exact: true }).fill("4");
  await publish(page);
  await expect.poll(async () => page.getByRole("region", { name: "Publish" }).getByRole("button", { name: "Publish now" }).count()).toBe(0);
  expect(stored()).toBeUndefined();

  await group("After a Radar offer he declined or ignored").getByRole("radio", { name: "No" }).check();
  await card.getByRole("radio", { name: "As Exclusive" }).check();
  await card.getByLabel("Other drivers first on").check();
  await card.getByLabel("Other drivers first, drivers", { exact: true }).fill("3");
  await card.getByLabel("Wait before it comes back on").check();
  await expect(card.getByLabel("Wait before it comes back, seconds", { exact: true })).toHaveValue("30");
  await card.getByLabel("Wait before it comes back, seconds", { exact: true }).fill("90");
  if (SHOTS) await card.screenshot({ path: shot("changed") });
  await publish(page);
  await expect.poll(() => stored()).toEqual({ afterExclusive: true, afterRadar: false, as: "exclusive", othersFirst: { on: true, drivers: 3 }, waitSeconds: 90 });

  await page.reload();
  await expect(group("After a Radar offer he declined or ignored").getByRole("radio", { name: "No" })).toBeChecked();
  await expect(card.getByRole("radio", { name: "As Exclusive" })).toBeChecked();
  await expect(card.getByLabel("Other drivers first, drivers", { exact: true })).toHaveValue("3");
  await expect(card.getByLabel("Wait before it comes back, seconds", { exact: true })).toHaveValue("90");
  if (SHOTS) await page.screenshot({ path: shot("page"), fullPage: true });
});

test("an older server is sent nothing, on Publish and on Save draft, and the page says so", async ({ page }) => {
  const { card, writes } = await open(page, "0.18.240");
  await card.getByRole("radio", { name: "As Radar" }).check();
  await publish(page);
  const text = page.getByText("Coming back to a driver: the server must be updated before you can change this.", { exact: false });
  await expect(text.first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: shot("older-server") });
  const bar = page.getByRole("region", { name: "Publish" });
  await expect(bar.getByRole("button", { name: "Publish now" })).toBeEnabled();
  await expect(card.getByRole("radio", { name: "As Radar" })).toBeChecked();
  expect(writes()).toEqual([]);
  await page.reload();
  await card.getByRole("radio", { name: "As Radar" }).check();
  await bar.getByRole("button", { name: /Save( as)? draft/ }).click();
  const modal = page.locator(".modal.open").last();
  if (await modal.count()) await modal.getByRole("button", { name: "Confirm" }).click();
  await expect(text.first()).toBeVisible();
  expect(writes()).toEqual([]);
});

test("both answers No: how, others first and the wait cannot be changed", async ({ page }) => {
  const { card } = await open(page, "0.18.241", { reoffer: { afterExclusive: false, afterRadar: false } });
  await expect(card.getByRole("radio", { name: "As Radar" })).toBeDisabled();
  await expect(card.getByLabel("Other drivers first on")).toBeDisabled();
  await expect(card.getByLabel("Wait before it comes back on")).toBeDisabled();
});

test("Ask one driver at most is 1: the card warns, shows the number, and its link opens the place to change it", async ({ page }) => {
  const { card } = await open(page, "0.18.241", { patch: { reaskLimit: 1 } });
  await expect(card.getByRole("status")).toContainText("nothing can ever come back");
  await expect(card).toContainText("Ask one driver at most: 1");
  if (SHOTS) await card.screenshot({ path: shot("warning") });
  await card.getByRole("link", { name: "Dispatch › Best driver" }).click();
  await expect(page.getByLabel("Ask one driver at most, offers", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Ask one driver at most, offers", { exact: true })).toBeInViewport();
  await expect(page).toHaveURL(/zone=Z002/);
});

test("the country's Standard has the card too", async ({ page }) => {
  const { card, stored } = await open(page, "0.18.241", { zone: "standard-SE" });
  await card.getByRole("radio", { name: "As Radar" }).check();
  await publish(page);
  await expect.poll(() => stored()).toMatchObject({ as: "radar" });
  expect(stored("Z002")).toBeUndefined();
});

for (const [code, button, title] of [["sv", /Svenska/, "Tillbaka till en förare"], ["fr", /Français/, "Retour vers un chauffeur"]] as const) {
  test(`the card in ${code}, on a phone`, async ({ page }) => {
    await open(page, "0.18.241", { language: { button, code }, reoffer: { othersFirst: { on: true, drivers: 3 }, waitSeconds: 90 } });
    await page.setViewportSize({ width: 390, height: 844 });
    const card = page.getByRole("region", { name: title, exact: true });
    await expect(card).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (SHOTS) {
      await page.setViewportSize({ width: 390, height: 1300 });
      await card.scrollIntoViewIfNeeded();
      await card.evaluate((node) => node.scrollIntoView({ block: "end" }));
      await card.screenshot({ path: shot(`phone-${code}`) });
    }
  });
}
