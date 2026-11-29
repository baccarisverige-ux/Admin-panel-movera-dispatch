import { expect, test, type Page } from "@playwright/test";

/** Contract v0.16.0 §11 (owner 2026-10-29): Crashes & errors, open to every admin role; the demo build has example groups. */
async function session(page: Page, agentId: string) {
  await page.addInitScript((id) => {
    localStorage.setItem("movera-admin-session", id);
    localStorage.setItem("movera-admin-activity", String(Date.now()));
  }, agentId);
}

for (const agent of ["anna", "maja", "nora"]) {
  test(`Crashes & errors: ${agent} sees it in the menu and opens it`, async ({ page }) => {
    await session(page, agent);
    await page.goto("/");
    await page.getByRole("link", { name: "Crashes & errors", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Crashes & errors" })).toBeVisible();
    await expect(page.getByText("No access")).toHaveCount(0);
    await expect(page.locator(".errors-page table").getByRole("row").nth(1)).toContainText("Rider");
  });
}

test("Crashes & errors: the viewer still cannot open the rest of System", async ({ page }) => {
  await session(page, "anna");
  await page.goto("/system");
  await expect(page.getByRole("heading", { name: "No access" })).toBeVisible();
});

test("Crashes & errors: three tabs (Rider app | Driver app | Admin panel), filters, mark fixed and reopen, empty state", async ({ page }) => {
  await session(page, "anna");
  await page.goto("/errors");
  const table = page.locator(".errors-page table");
  // v0.18.187 (owner "clear separation for each app and admin panel"): each tab its own crash list.
  await page.getByRole("tab", { name: /Driver app/ }).click();
  await expect(table.getByRole("row").nth(1)).toContainText("Cannot read properties of undefined");
  await expect(table.getByRole("row").nth(1)).toContainText("Android");
  await expect(table.getByRole("row").nth(1)).toContainText("1.4.2");
  await expect(table).not.toContainText("ETIMEDOUT");

  await page.getByRole("tab", { name: /Admin panel/ }).click();
  await expect(page.getByText("1 groups")).toBeVisible();
  await expect(table).toContainText("ETIMEDOUT");

  await page.getByRole("tab", { name: /Rider app/ }).click();
  await page.getByLabel("Platform", { exact: true }).selectOption("ios");
  await expect(table).not.toContainText("Android");
  await page.getByLabel("Platform", { exact: true }).selectOption("");

  await page.getByRole("tab", { name: /Driver app/ }).click();
  const first = table.getByRole("row").nth(1);
  await expect(first.locator(".errors-pill")).toHaveText("Open");
  await first.getByRole("button", { name: "Mark fixed" }).click();
  await expect(first.locator(".errors-pill")).toHaveText("Fixed");
  await first.getByRole("button", { name: "Reopen" }).click();
  await expect(first.locator(".errors-pill")).toHaveText("Open");

  await page.getByRole("tab", { name: /Admin panel/ }).click();
  await page.getByLabel("Status", { exact: true }).selectOption("fixed");
  await expect(page.getByText("No crashes or errors here.")).toBeVisible();
});
