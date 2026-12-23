import { expect, test, type Page } from "@playwright/test";
import { API, fakeTripServer, signIn } from "./live-fake";

/**
 * L-DASHBOARD-DATE-TEST (leading 05:12): the date picked on the Dashboard must stay while the page loads: picked while
 * the first lists are still on their way, and after a reload of a dashboard link that carries the date.
 */
const DAY = "2026-12-01";
/** The date box shows the day as the admin's locale writes it. */
const SHOWN = "01/12/2026";

async function slowLists(page: Page, ms: number): Promise<{ held: number }> {
  const seen = { held: 0 };
  // Registered after the fakes, so it answers first (newest route first), then hands the call on to the fake.
  for (const path of ["trips", "drivers", "reservations"]) {
    await page.route(new RegExp(`${API.replace(/[.]/g, "\\.")}/api/v1/admin/${path}(\\?|$)`), async (route) => {
      seen.held += 1;
      await new Promise((done) => setTimeout(done, ms));
      await route.fallback();
    });
  }
  return seen;
}

const datePicker = (page: Page) => page.getByLabel("Pick a date");

test("a date picked while the lists still load stays picked once they arrive", async ({ page }) => {
  await fakeTripServer(page);
  await signIn(page, "Dashboard");
  const slow = await slowLists(page, 2500);
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "Dashboard" })).toBeVisible();
  await datePicker(page).fill(DAY);
  await expect(page).toHaveURL(new RegExp(`period=date&on=${DAY}`));
  await page.waitForTimeout(4000);
  await expect(page).toHaveURL(new RegExp(`period=date&on=${DAY}`));
  await expect(datePicker(page)).toHaveValue(SHOWN);
  expect(slow.held, "the lists really were slow").toBeGreaterThan(0);
});

test("a dashboard link with a date keeps it through sign-in restore and loading", async ({ page }) => {
  await fakeTripServer(page);
  await signIn(page, "Dashboard");
  const slow = await slowLists(page, 2500);
  await page.goto(`/?period=date&on=${DAY}`);
  await expect(page.getByRole("heading", { level: 2, name: "Dashboard" })).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(page).toHaveURL(new RegExp(`period=date&on=${DAY}`));
  await expect(datePicker(page)).toHaveValue(SHOWN);
  expect(slow.held, "the lists really were slow").toBeGreaterThan(0);
});

test("a date picked during loading survives a tab change", async ({ page }) => {
  await fakeTripServer(page);
  await signIn(page, "Dashboard");
  const slow = await slowLists(page, 2500);
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "Dashboard" })).toBeVisible();
  await datePicker(page).fill(DAY);
  await page.getByRole("tab", { name: "Live" }).click();
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.waitForTimeout(4000);
  await expect(page).toHaveURL(new RegExp(`period=date&on=${DAY}`));
  await expect(datePicker(page)).toHaveValue(SHOWN);
  expect(slow.held, "the lists really were slow").toBeGreaterThan(0);
});
