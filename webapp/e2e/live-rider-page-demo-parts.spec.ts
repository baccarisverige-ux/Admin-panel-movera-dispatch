import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * A rider's page and the Riders tiles on live: a form without its Save is not shown, and what is not read from the
 * server says "Not connected yet", never "None right now." or 0.
 */
const ALL = [...ADMIN.permissions, "settings.read", "riders.read", "riders.promotions", "riders.promotions.start", "finance.read", "finance.edit", "payments.refund"];

async function open(page: Page, path: string, language = "en") {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language, role: "super", permissions: ALL } } as never);
  await fakeSettings(page);
  await signIn(page, language === "en" ? "Dashboard" : "Tableau de bord");
  await page.goto(path);
}
const tabs = (page: Page) => page.locator(".fd-page").getByRole("tab");

test("no Promotion button and no Promotions tab on a rider's page", async ({ page }) => {
  await open(page, "/riders/R501");
  await expect(tabs(page).filter({ hasText: "Wallet & refunds" })).toBeVisible();
  await expect(tabs(page).filter({ hasText: "Promotions" })).toHaveCount(0);
  await expect(page.locator('[data-command="admin.rider.promoAdd"]')).toHaveCount(0);
});

test("the old address of the tab opens the overview, without the promotion form", async ({ page }) => {
  await open(page, "/riders/R501?tab=promotions");
  await expect(tabs(page).filter({ hasText: "Overview" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Most it can cost")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Active promotions" })).toBeVisible();
});

test("Active promotions says Not connected yet", async ({ page }) => {
  await open(page, "/riders/R501");
  const box = page.locator("section.fd-box").filter({ has: page.getByRole("heading", { name: "Active promotions" }) });
  await expect(box).toContainText("Not connected yet");
  await expect(box).not.toContainText("None right now.");
});

test("no Refund a ride section, and no button that leads to it", async ({ page }) => {
  await open(page, "/riders/R501?tab=wallet");
  await expect(page.getByTestId("live-wallet-credit")).toBeVisible();
  await expect(page.getByLabel("Refund amount")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Refund a ride" })).toHaveCount(0);
  await tabs(page).filter({ hasText: "Bookings" }).click();
  await page.getByRole("button").filter({ has: page.locator(".rd-b-status.s-completed") }).first().click();
  await expect(page.locator(".rd-booking-more").first()).toContainText("Paid");
  await expect(page.getByRole("button", { name: "Refund this ride" })).toHaveCount(0);
});

test("the tile With promotion says Not connected yet; the other tiles keep their numbers", async ({ page }) => {
  await open(page, "/riders");
  const tile = (name: string) => page.getByRole("region", { name: "Rider categories" }).locator(".rd-seg").filter({ hasText: name });
  await expect(tile("All riders").locator("strong")).toHaveText(/^\d+$/);
  await expect(tile("With promotion").locator("strong")).toHaveText("Not connected yet");
});

test("no Refund button at the top; Add money stays", async ({ page }) => {
  await open(page, "/riders/R501");
  const top = page.locator(".fd-hero-actions");
  await expect(top.getByRole("button", { name: "Add money" })).toBeVisible();
  await expect(top.getByRole("button", { name: "Refund" })).toHaveCount(0);
});

test("the tile With promotion is not pressable, and its old address lists every rider; the other tiles still filter", async ({ page }) => {
  await open(page, "/riders?seg=promo");
  const tiles = page.getByRole("region", { name: "Rider categories" });
  await expect(tiles.getByText("With promotion")).toBeVisible();
  await expect(tiles.getByRole("button").filter({ hasText: "With promotion" })).toHaveCount(0);
  await expect(tiles.getByRole("button").filter({ hasText: "All riders" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/No rider in with promotion/)).toHaveCount(0);
  await tiles.getByText("With promotion").click();
  await expect(page).toHaveURL(/seg=promo$/);
  await tiles.getByRole("button").filter({ hasText: "Unpaid balance" }).click();
  await expect(page).toHaveURL(/seg=unpaid/);
});
