import { expect, test } from "@playwright/test";
import { ADMIN, fakeTripServer, signIn } from "./live-fake";

/**
 * Riders › Promotions on live: "Badges & look" is not shown (no server path and no contract for it yet,
 * dispatch/hiddenSettings.ts). The three other tabs stay, and an old link to the tab opens Promotions.
 */
test("live Riders › Promotions: Promotions, Cards and Groups, no Badges & look", async ({ page }) => {
  const badgeCalls: string[] = [];
  page.on("request", (request) => { if (/\/badge$|\/admin\/settings\//.test(new URL(request.url()).pathname)) badgeCalls.push(request.url()); });
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "settings.read", "settings.publish", "riders.read", "riders.promotions"] } });
  await signIn(page, "Dashboard");
  for (const path of ["/riders/promotions", "/riders/promotions?tab=badges"]) {
    await page.goto(path);
    const tabs = page.getByRole("tablist", { name: "Rider promotions" }).getByRole("tab");
    await expect(tabs).toHaveText(["Promotions", "Cards", "Groups"]);
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Badges & look" })).toHaveCount(0);
    for (const index of [1, 2, 0]) {
      await tabs.nth(index).click();
      await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
    }
  }
  expect(badgeCalls).toEqual([]);
});

for (const [who, extra, shown] of [["settings.read only", [], 0], ["settings.read and riders.read", ["riders.read"], 1]] as const) {
  test(`live menu: Rider promotions, ${who}`, async ({ page }) => {
    await fakeTripServer(page, { admin: { permissions: ["overview.read", "settings.read", ...extra] } });
    await signIn(page, "Dashboard");
    await expect(page.locator('a[href^="/pricing"]').first()).toBeVisible();
    await expect(page.locator('a[href^="/riders/promotions"]')).toHaveCount(shown);
  });
}

test("live: a person with settings.read only starts on a page they may open", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: ["settings.read"] } });
  await signIn(page, "Pricing");
  await expect(page).toHaveURL(/\/pricing/);
});
