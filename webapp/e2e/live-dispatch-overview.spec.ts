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

async function open(page: Page, tab: "exclusive" | "radar", language: { button: RegExp; code: string } | null = null) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await fakeTripServer(page, { admin: RIGHTS });
  const settings = await fakeSettings(page);
  await page.route(`${API}/healthz`, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ status: "ok", contract: "0.18.245" }) }));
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
