import { expect, test, type Page } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Riders on live offers the real Riders › Promotions page only, never the built-in demo promotions: the tab, "New
 * promotion" and "Add promotion" open it, for the people who may open it from the menu. Others see no such tab or button.
 */
const ALL = [...ADMIN.permissions, "settings.read", "riders.read", "riders.promotions", "riders.promotions.start"];
const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const WINTER = {
  promotionId: "prm_1", country: "SE", zoneIds: [], currency: "SEK", timeZone: "Europe/Stockholm", names: { en: "Winter rides", sv: "Winter rides", fr: "Winter rides" }, texts: { en: "x", sv: "x", fr: "x" },
  audience: "picked", groupId: null, pickedRiderIds: ["rid_1"], percentOff: 20, cap: sek(5000), minFare: sek(0), categoryIds: [], ridesPerRider: 2,
  budget: sek(1_000_000), budgetUsed: sek(0), paid: sek(0), held: sek(0), maxRiders: null, minDistanceMeters: 0,
  startsLocal: "2026-12-01T00:00", endsLocal: "2026-12-31T23:59", startsAt: "2026-11-30T23:00:00Z", endsAt: "2026-12-31T22:59:00Z",
  look: { bandColour: "#111111", tagColour: "#111111" }, showOnHome: false, designs: [], cardId: null, card: null, status: "running", pausedReason: null,
  version: 1, createdBy: "adm_1", createdAt: "2026-11-30T10:00:00Z", updatedAt: "2026-11-30T10:00:00Z",
};

async function start(page: Page, permissions: string[], path: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { language: "en", permissions } });
  await fakeSettings(page);
  await page.route(/\/admin\/promotions\?/, (route) => route.fulfill({ json: { promotions: [WINTER], nextCursor: null } }));
  await signIn(page, "Dashboard");
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 2, name: "Riders", exact: true })).toBeVisible();
}
const tabs = (page: Page) => page.getByRole("tablist", { name: "Riders sections" });
async function noDemo(page: Page) {
  await expect(page.getByText(/WELCOME30|THANKYOU20|Automatic promotions/)).toHaveCount(0);
  await expect(page.getByText("Running now")).toHaveCount(0);
}
async function realPage(page: Page) {
  await expect(page).toHaveURL(/\/riders\/promotions(\?|$)/);
  await expect(page.getByRole("tablist", { name: "Rider promotions" })).toBeVisible();
  await noDemo(page);
}

test("the tab Promotions opens the real page", async ({ page }) => {
  await start(page, ALL, "/riders");
  await tabs(page).getByRole("tab", { name: "Promotions" }).click();
  await realPage(page);
  await expect(page.getByTestId("promotions-list")).toContainText("Winter rides");
  await page.goBack();
  await expect(tabs(page).getByRole("tab", { name: "Riders" })).toHaveAttribute("aria-selected", "true");
});

test("the old address goes to the real page, and Back does not return to it", async ({ page }) => {
  await start(page, ALL, "/riders");
  await page.goto("/riders?view=promotions&country=SE");
  await realPage(page);
  await expect(page.getByTestId("promotions-list")).toContainText("Winter rides");
  await page.goBack();
  await expect(page).toHaveURL(/\/riders$/);
});

test("New promotion opens the real form; closed or read again, it does not come back by itself", async ({ page }) => {
  await start(page, ALL, "/riders");
  await page.getByRole("button", { name: "New promotion" }).click();
  await realPage(page);
  const form = page.getByTestId("promotion-form");
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: /^2 Who/ }).click();
  await expect(form.getByText("0 picked riders")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("promotions-list")).toContainText("Winter rides");
  await expect(form).toHaveCount(0);
});

test("Add promotion hands the ticked riders to the real form", async ({ page }) => {
  await start(page, ALL, "/riders");
  const boxes = page.getByRole("list", { name: "Riders", exact: true }).getByRole("checkbox");
  const names = (await Promise.all([0, 1].map((at) => boxes.nth(at).getAttribute("aria-label")))).map((label) => label!.replace("Select ", ""));
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByRole("region", { name: "Selected riders" }).getByRole("button", { name: "Add promotion" }).click();
  await realPage(page);
  const form = page.getByTestId("promotion-form");
  await form.getByRole("button", { name: /^2 Who/ }).click();
  await expect(form.getByText("2 picked riders")).toBeVisible();
  for (const name of names) await expect(form.getByRole("list", { name: "Riders to choose" }).getByRole("checkbox", { name })).toBeChecked();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/riders-add-promotion.png` });

  // Another tab of the page and back: the list, not the form again.
  await page.getByRole("tab", { name: "Cards" }).click();
  await page.getByRole("tab", { name: "Promotions" }).click();
  await expect(page.getByTestId("promotions-list")).toContainText("Winter rides");
  await expect(form).toHaveCount(0);
});

for (const [who, permissions] of [
  ["who may not open the real page", ALL.filter((right) => right !== "settings.read")],
  ["who may only read riders", ADMIN.permissions.filter((right) => right !== "settings.read")],
] as const) {
  test(`a person ${who} sees no Promotions tab, no button and no demo promotion`, async ({ page }) => {
    await start(page, [...permissions], "/riders?view=promotions");
    await expect(page.getByRole("list", { name: "Riders", exact: true })).toBeVisible();
    await expect(tabs(page).getByRole("tab")).toHaveCount(2);
    await expect(tabs(page).getByRole("tab", { name: "Riders" })).toHaveAttribute("aria-selected", "true");
    await noDemo(page);
    await page.getByRole("list", { name: "Riders", exact: true }).getByRole("checkbox").first().check();
    await expect(page.getByRole("region", { name: "Selected riders" })).toBeVisible();
    await expect(page.getByRole("button", { name: /New promotion|Add promotion/ })).toHaveCount(0);
    await tabs(page).getByRole("tab", { name: "Insights" }).click();
    await expect(tabs(page).getByRole("tab", { name: "Insights" })).toHaveAttribute("aria-selected", "true");
    await noDemo(page);
  });
}

test("who may open the real page but not make promotions sees the tab and no button", async ({ page }) => {
  await start(page, [...ADMIN.permissions.filter((right) => right !== "riders.promotions"), "settings.read"], "/riders");
  await expect(tabs(page).getByRole("tab", { name: "Promotions" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Riders", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /New promotion|Add promotion/ })).toHaveCount(0);
});
