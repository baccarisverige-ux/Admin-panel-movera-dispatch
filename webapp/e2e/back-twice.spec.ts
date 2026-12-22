import { expect, test } from "@playwright/test";

/**
 * Back pressed twice quickly, on pages where Back first closes what is open and then leaves the page. The address changes
 * at once, the page is drawn a moment later: the second press must read the address, else it closes the same thing again
 * and nothing happens. The same for Dispatch is in dispatch.spec.ts.
 */
const PAGES = [
  { name: "Onboarding, the steps", open: "/onboarding?view=steps", opened: "Onboarding steps for Sweden" },
  { name: "Reports, one admin's work", open: "/reports?tab=work&admin=nora", opened: "Reports for Sweden" },
  { name: "Alerts, the settings", open: "/alerts?view=settings", opened: "Alerts in Sweden" },
  { name: "Support, the settings", open: "/support?view=settings", opened: "Support settings" },
  { name: "Support, the team numbers", open: "/support?view=team", opened: "Support team numbers" },
  { name: "Chat, the settings", open: "/chat?view=settings", opened: "Chat settings" },
] as const;

for (const item of PAGES) {
  test(`${item.name}: Back pressed twice quickly closes it and goes to the page before`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("movera-admin-session", "nora");
      localStorage.setItem("movera-admin-activity", String(Date.now()));
    });
    await page.goto("/trips");
    await expect(page.locator("button.dx-back")).toBeVisible();
    await page.goto(item.open);
    await expect(page.getByRole("heading", { name: item.opened, level: 2 })).toBeVisible();
    await page.locator("button.dx-back").evaluate((button: HTMLButtonElement) => { setTimeout(() => { button.click(); button.click(); }); });
    await expect(page).toHaveURL(/\/trips$/);
  });

  test(`${item.name}: Back pressed once only closes it`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("movera-admin-session", "nora");
      localStorage.setItem("movera-admin-activity", String(Date.now()));
    });
    await page.goto(item.open);
    await expect(page.getByRole("heading", { name: item.opened, level: 2 })).toBeVisible();
    await page.locator("button.dx-back").click();
    await expect(page).toHaveURL((url) => url.pathname === item.open.split("?")[0] && !url.searchParams.has("view") && !url.searchParams.has("admin"));
  });
}
