import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** The rider group form: a rating can be typed with a decimal, and a whole number takes digits only. */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const NOT_COMPLETE = "A rule is not complete. Check its value.";
const MAX_RIDERS = "Max riders is a whole number from 1, or empty for no limit.";
type Body = { maxRiders: number | null; rules: { key: string; value: unknown }[] };

async function form(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: [...ADMIN.permissions, "settings.read", "settings.publish", "riders.promotions"] } } as never);
  await fakeSettings(page);
  const saved: Body[] = [];
  const answer = (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.method() !== "GET" && !path.endsWith("/preview")) saved.push(request.postDataJSON());
    return json(route, 200, path.endsWith("/preview") ? { matches: 3, placesLeft: null, waiting: 0 } : path.endsWith("/settings") ? { version: 1, nightlyRecountOn: false } : { items: [], groups: [], nextCursor: null });
  };
  await page.route(`${API}/api/v1/admin/rider-groups**`, answer);
  await page.route(`${API}/api/v1/admin/rider-groups/**`, answer);
  await signIn(page, "Dashboard");
  await page.getByRole("navigation").getByRole("link", { name: "Rider promotions" }).first().click();
  await page.getByRole("tab", { name: /Groups/ }).first().click();
  await page.locator('[data-command="admin.server.riderGroupCreate"]').first().click();
  const f = page.getByTestId("group-form");
  await f.getByLabel("Group name").fill("Big spenders");
  return { f, saved, save: () => f.getByRole("button", { name: "Save", exact: true }).click() };
}

for (const typed of ["4,8", "4.8"]) test(`rating rule: "${typed}" can be typed and is 4.8`, async ({ page }) => {
  const { f, saved, save } = await form(page);
  await f.getByTestId("add-rule").click();
  await f.locator('[data-filter="rating"]').click();
  const box = f.getByLabel("Value").nth(1);
  await expect(box).toHaveValue("4.5");
  await box.press("Control+A");
  await box.pressSequentially(typed, { delay: 30 });
  await expect(box).toHaveValue(typed);
  await save();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]!.rules.find((rule) => rule.key === "rating")!.value).toBe(4.8);
});
for (const typed of ["4,875", "1,500", "48", "4 8"]) test(`rating rule: "${typed}" is refused and stays to be read`, async ({ page }) => {
  const { f, saved, save } = await form(page);
  await f.getByTestId("add-rule").click();
  await f.locator('[data-filter="rating"]').click();
  const box = f.getByLabel("Value").nth(1);
  await box.press("Control+A");
  await box.pressSequentially(typed, { delay: 30 });
  await expect(box).toHaveValue(typed);
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await save();
  await expect(f.getByRole("alert")).toHaveText(NOT_COMPLETE);
  expect(saved).toEqual([]);
  // A good value right after the refusal is taken.
  await box.fill("4,5");
  await expect(box).not.toHaveAttribute("aria-invalid", "true");
  await save();
  await expect.poll(() => saved.length).toBe(1);
});
for (const typed of ["1,500", "10.000", "1,5", "1 500"]) test(`number of rides: "${typed}" is refused`, async ({ page }) => {
  const { f, saved, save } = await form(page);
  const box = f.getByLabel("Value").first();
  await box.press("Control+A");
  await box.pressSequentially(typed, { delay: 30 });
  await expect(box).toHaveValue(typed);
  await save();
  await expect(f.getByRole("alert")).toHaveText(NOT_COMPLETE);
  expect(saved).toEqual([]);
});
for (const typed of ["10.000", "1.000", "10,000", "10 000"]) test(`Max riders: "${typed}" is refused`, async ({ page }) => {
  const { f, saved, save } = await form(page);
  await f.getByLabel("Max riders").pressSequentially(typed, { delay: 30 });
  await save();
  await expect(f.getByRole("alert")).toHaveText(MAX_RIDERS);
  expect(saved).toEqual([]);
  await f.getByLabel("Max riders").fill("10000");
  await save();
  await expect.poll(() => saved.map((body) => body.maxRiders)).toEqual([10000]);
});
test("removing a rule keeps the number of the rule under it", async ({ page }) => {
  const { f, saved, save } = await form(page);
  await f.getByLabel("Value").first().fill("7");
  await f.getByTestId("add-rule").click();
  await f.locator('[data-filter="rating"]').click();
  await f.getByLabel("Value").nth(1).fill("4,8");
  await f.getByRole("button", { name: "Remove rule" }).first().click();
  await expect(f.getByLabel("Value")).toHaveValue("4.8");
  await save();
  await expect.poll(() => saved.map((body) => body.rules.map((rule) => rule.value))).toEqual([[4.8]]);
});
