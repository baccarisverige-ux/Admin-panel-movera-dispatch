import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Job dispatch-comeback (contract v0.18.190; owner 2026-11-30 "Yes, build"): Dispatch › Radar · Exclusive shows Overview
 * and What will happen, read-only, computed from the zone draft. They change at once and send nothing.
 * OVERVIEW_SHOTS=1 writes the screenshots.
 */
const RIGHTS = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish", "dispatch.edit"] };
const SHOTS = process.env["OVERVIEW_SHOTS"] === "1";
if (SHOTS) test.use({ deviceScaleFactor: 2 });
const shot = (name: string) => `e2e/dispatch-overview/screenshots/${name}.png`;

async function open(page: Page, tab: "exclusive" | "radar", language: { button: RegExp; code: string } | null = null, control: Record<string, unknown> | null = null) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: RIGHTS });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract: "0.18.245" }) }));
  // Registered after the fakes: the newest route answers first.
  if (control) await page.route(`${API}/api/v1/admin/zones/Z002/dispatch-control`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: JSON.stringify({ zoneId: "Z002", version: 1, ...control }) }));
  await signIn(page, "Dashboard");
  if (language) {
    await page.getByTestId("language-quick-switch").getByRole("button", { name: language.button }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", language.code);
  }
  await page.goto(`/dispatch/radar?tab=${tab}&zone=Z002`);
  return { settings, writes: () => settings.sent.filter((call) => call.method !== "GET") };
}

test("Exclusive tab: Overview and What will happen show, follow the draft at once and send nothing", async ({ page }) => {
  const { writes } = await open(page, "exclusive");
  const overview = page.getByTestId("dispatch-overview");
  const timeline = page.getByTestId("dispatch-timeline");
  await expect(overview).toBeVisible();
  await expect(timeline.locator("li").first()).toBeVisible();
  await expect(timeline.locator("li").last()).toContainText("End of the search");
  await expect(overview).toContainText("Drivers who said no may come back");
  if (SHOTS) {
    await page.getByRole("region", { name: "Overview", exact: true }).screenshot({ path: shot("overview-en") });
    await page.getByRole("region", { name: "What will happen", exact: true }).screenshot({ path: shot("timeline-en") });
  }

  await page.getByLabel("Exclusive drivers", { exact: true }).fill("4");
  await expect(overview).toContainText("Exclusive: 4 drivers");

  const card = page.getByRole("region", { name: "Coming back to a driver", exact: true });
  await card.getByRole("radiogroup", { name: "After an Exclusive he declined or ignored", exact: true }).getByRole("radio", { name: "No" }).check();
  await card.getByRole("radiogroup", { name: "After a Radar offer he declined or ignored", exact: true }).getByRole("radio", { name: "No" }).check();
  await expect(overview).toContainText("Drivers who said no never get it again");
  expect(writes()).toEqual([]);
});

test("Radar tab shows both cards too", async ({ page }) => {
  await open(page, "radar");
  await expect(page.getByTestId("dispatch-overview")).toBeVisible();
  await expect(page.getByTestId("dispatch-timeline")).toBeVisible();
});

for (const language of [{ button: /Svenska/, code: "sv", word: "Översikt" }, { button: /Français/, code: "fr", word: "Vue d’ensemble" }]) {
  test(`${language.code}: the cards are in the chosen language`, async ({ page }) => {
    await open(page, "exclusive", language);
    const overview = page.getByTestId("dispatch-overview");
    await expect(overview).toBeVisible();
    await expect(page.getByRole("region", { name: language.word, exact: true })).toBeVisible();
    await expect(overview).not.toContainText("Drivers who said no");
    if (SHOTS) {
      await page.getByRole("region", { name: language.word, exact: true }).screenshot({ path: shot(`overview-${language.code}`) });
      await page.getByTestId("dispatch-timeline").screenshot({ path: shot(`timeline-${language.code}`) });
    }
  });
}

// L-DISPATCH-CARD-OVERRIDES: a pause or a mode forced in Live wins over the timeline; the card says so in one line.
for (const [control, words] of [[{ paused: true, mode: null }, "Dispatch is paused in this zone."], [{ paused: false, mode: "radar" }, "Live forces Radar in this zone"]] as const) {
  test(`What will happen says what wins: ${words}`, async ({ page }) => {
    await open(page, "exclusive", null, { ...control, by: "A1", at: "2026-12-23T03:00:00Z" });
    await expect(page.getByRole("region", { name: "What will happen", exact: true }).getByTestId("dispatch-override")).toContainText(words);
    if (SHOTS) await page.getByRole("region", { name: "What will happen", exact: true }).screenshot({ path: shot(`override-${control.paused ? "paused" : "forced"}`) });
  });
}

test("no pause, no forced mode, no time rule: no extra line", async ({ page }) => {
  await open(page, "exclusive", null, { paused: false, mode: null });
  await expect(page.getByTestId("dispatch-timeline")).toBeVisible();
  await expect(page.getByTestId("dispatch-override")).toHaveCount(0);
});
