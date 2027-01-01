import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** Rider groups on live: a group held only by a promotion this admin may not see (the server names nobody). */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const AT = "2026-12-09T03:10:00Z";
const GROUP = { groupId: "rgp_1", name: "Gold riders", country: "SE", builtIn: false, rules: [{ key: "rides", op: "gte", value: 20, periodDays: 30 }], maxRiders: null, whenFull: "wait_list", members: 3, waiting: 0, lastCountedAt: AT, recount: { state: "idle" }, status: "active", usedBy: [], version: 1, createdAt: AT, updatedAt: AT };

async function open(page: Page, details: string[], usedBy: unknown[] = []) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: [...ADMIN.permissions, "settings.read", "settings.publish", "riders.promotions", "riders.promotions.start"] } } as never);
  await fakeSettings(page);
  await page.route(/\/api\/v1\/admin\/rider-groups/, (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (path.endsWith("/preview")) return json(route, 200, { matches: 3 });
    if (path.endsWith("/settings")) return json(route, 200, { version: 1, nightlyRecountOn: false });
    if (method !== "GET") return json(route, 409, { code: "conflict", reason: "group_in_use", message: "Used by an active promotion.", details });
    return json(route, 200, path.endsWith("/rider-groups") ? { items: [{ ...GROUP, usedBy }, { ...GROUP, groupId: "rgp_2", name: "Silver riders" }], nextCursor: null } : { ...GROUP, heldByPromotions: [] });
  });
  await signIn(page, "Dashboard");
  await page.goto("/riders/promotions?tab=groups");
  await expect(page.getByText("Gold riders").first()).toBeVisible();
}
async function change(page: Page) {
  await page.locator('[data-command="admin.server.riderGroupEdit"]').first().click();
  const form = page.getByTestId("group-form");
  await form.getByLabel("Group name").fill("Gold riders 2");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  return form;
}

test("a change refused without a name reads as a closed sentence", async ({ page }) => {
  await open(page, []);
  const form = await change(page);
  await expect(form.getByText(/^Used by an active promotion/)).toHaveText("Used by an active promotion.");
});

test("archiving refused without a name reads as a closed sentence", async ({ page }) => {
  await open(page, []);
  await page.locator('[data-command="admin.server.riderGroupArchive"]').first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Used by an active promotion" })).toHaveText("Used by an active promotion.");
});

test("guard: with names the sentence ends on the names", async ({ page }) => {
  await open(page, ["Winter 20%"]);
  const form = await change(page);
  await expect(form.getByText(/^Used by an active promotion/)).toHaveText("Used by an active promotion: Winter 20%");
});

test("guard: with empty lists neither the list nor the form says that the group is not used", async ({ page }) => {
  await open(page, []);
  const none = page.getByText(/not used|no promotion uses|unused/i);
  await expect(none).toHaveCount(0);
  await page.locator('[data-command="admin.server.riderGroupEdit"]').first().click();
  await expect(page.getByTestId("group-form")).toBeVisible();
  await expect(none).toHaveCount(0);
  await expect(page.getByTestId("held-by-promotions")).toHaveCount(0);
});

const question = (page: Page) => page.getByRole("alertdialog");
const ask = (page: Page, row = 0) => page.locator('[data-command="admin.server.riderGroupArchive"]').nth(row).click();
const REST = "It leaves the list and its riders are no longer counted. It is kept in the history.";
const WINTER = { promotionId: "prm_w", name: "Winter 20%", active: true };

test("the question before Archive names the active promotion that uses the group", async ({ page }) => {
  await open(page, [], [WINTER, { promotionId: "prm_o", name: "Old 10%", active: false }]);
  await ask(page);
  await expect(question(page).locator("p").first()).toHaveText(`Used by an active promotion: Winter 20%. ${REST}`);
  await expect(question(page).getByRole("button", { name: "Archive" })).toBeEnabled();
  await expect(page.getByText("No promotion uses this group")).toHaveCount(0);
});

test("after the refusal the question no longer says that no promotion uses the group; another group's question is a new one", async ({ page }) => {
  await open(page, []);
  await ask(page);
  await question(page).getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Used by an active promotion" })).toBeVisible();
  await expect(question(page).locator("p").first()).toHaveText(REST);
  await expect(page.getByText("No promotion uses this group")).toHaveCount(0);
  await ask(page, 1);
  await expect(question(page).locator("p").first()).toHaveText(`No promotion uses this group. ${REST}`);
  await expect(page.getByRole("alert").filter({ hasText: "Used by an active promotion" })).toHaveCount(0);
});

test("guard: unused, or used only by a promotion that is over, the question reads as before", async ({ page }) => {
  await open(page, [], [{ promotionId: "prm_o", name: "Old 10%", active: false }]);
  await ask(page);
  await expect(question(page).locator("p").first()).toHaveText(`No promotion uses this group. ${REST}`);
});
