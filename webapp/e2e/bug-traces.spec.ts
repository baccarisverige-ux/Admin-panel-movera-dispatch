import { expect, test, type Page } from "@playwright/test";

/**
 * Contract v0.18.187 (contract.json#diagnosticTrace; owner 2026-11-29 "I want bug log for each functionality of both
 * apps", "add log for admin itself! Make it clear separation for each app and admin panel"): Crashes & errors in the demo
 * build (example data, no real person): the three tabs, each with its own crash list, its own traces that are not
 * crashes, its own switch; a crash row opens its bug log; "Trace this person" on a driver page.
 */
async function session(page: Page, agentId: string) {
  await page.addInitScript((id) => {
    localStorage.setItem("movera-admin-session", id);
    localStorage.setItem("movera-admin-activity", String(Date.now()));
  }, agentId);
}
const shot = (name: string) => (process.env.TRACE_SHOT ? { path: `${process.env.TRACE_SHOT}/${name}` } : undefined);

test("three tabs: rider, driver (crash row -> bug log, suspicious radar sound), admin panel", async ({ page }) => {
  await session(page, "anna");
  await page.setViewportSize({ width: 1440, height: 2200 });
  await page.goto("/errors");
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveText([/Rider app/, /Driver app/, /Admin panel/]);
  await expect(page.getByRole("switch", { name: "Bug traces on" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Bug log: Rider app" })).toBeChecked();
  const s1 = shot("tab-rider-app-en.png");
  if (s1) await page.screenshot({ ...s1, fullPage: true });

  await page.getByRole("tab", { name: /Driver app/ }).click();
  await expect(page.getByRole("switch", { name: "Bug log: Driver app" })).toBeChecked();
  const crashRow = page.locator(".errors-page table").getByRole("row").filter({ hasText: "Cannot read properties" });
  await crashRow.getByRole("button", { name: "Bug log" }).click();
  const linked = page.getByTestId("bug-traces-crash");
  await expect(linked.getByTestId("trace-timeline").locator("li")).toHaveCount(4);
  const other = page.getByTestId("bug-traces-other");
  await other.getByRole("row").filter({ hasText: "drv_demo_1" }).getByRole("button", { name: "Details" }).click();
  const timeline = other.getByTestId("trace-timeline");
  await expect(timeline.locator("li")).toHaveCount(12);
  await expect(timeline.locator("li.bt-alarm")).toHaveCount(2);
  const s2 = shot("tab-driver-app-en.png");
  if (s2) await page.screenshot({ ...s2, fullPage: true });
  await timeline.getByRole("button", { name: "sound", exact: true }).click();
  await expect(timeline.locator("li")).toHaveCount(3);

  await page.getByRole("tab", { name: /Admin panel/ }).click();
  await expect(page.getByRole("switch", { name: "Bug log: Admin panel" })).toBeChecked();
  const crashes = page.getByTestId("bug-traces-crashes");
  await crashes.getByRole("row").filter({ hasText: "adm_demo_1" }).getByRole("button", { name: "Details" }).click();
  await expect(crashes.getByTestId("trace-timeline").locator("li.bt-alarm")).toHaveCount(1);
  const s3 = shot("tab-admin-panel-en.png");
  if (s3) await page.screenshot({ ...s3, fullPage: true });
  await page.getByRole("switch", { name: "Bug log: Admin panel" }).click();
  await expect(page.getByRole("switch", { name: "Bug log: Admin panel" })).not.toBeChecked();
});

test("Bug traces: trace this person on a driver page", async ({ page }) => {
  await session(page, "anna");
  await page.goto("/drivers");
  await page.getByRole("row").nth(1).getByRole("link").first().click();
  const card = page.getByTestId("trace-person-switch");
  await expect(card.getByRole("switch", { name: "Trace this person" })).not.toBeChecked();
  await card.getByRole("switch", { name: "Trace this person" }).click();
  await expect(card.getByRole("switch", { name: "Trace this person" })).toBeChecked();
  await expect(card).toContainText("On until");
  const s = shot("trace-person-switch-en.png");
  if (s) await card.screenshot(s);
});
