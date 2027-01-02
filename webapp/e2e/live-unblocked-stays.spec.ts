import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** "Unblocked" on the rider's page can be read: it stays when the read after it says there is no block and no refused attempt any more. */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const FREE = { blocked: false, failuresLastHour: 0, failuresLastDay: 0, lastSources: [] };

async function start(page: Page, refused = false) {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: [...new Set([...ADMIN.permissions, "finance.read", "finance.edit"])] }, trips: [], riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] } as never);
  await fakeSettings(page);
  let block: Record<string, unknown> = { blocked: true, until: "2026-12-16T10:00:00Z", failuresLastHour: 5, failuresLastDay: 5, lastSources: [] };
  let reads = 0;
  await page.route(`${API}/api/v1/admin/riders/*/card-block**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const own = request.url().includes("/R501/");
    if (request.method() === "GET") { if (own) reads += 1; return json(route, 200, own ? { riderId: "R501", ...block } : { riderId: "R502", ...FREE }); }
    if (refused) return json(route, 409, { code: "conflict", message: "Not now.", requestId: "r", retryable: false });
    block = FREE;
    return json(route, 200, { riderId: "R501", ...FREE });
  });
  await signIn(page, "Dashboard");
  await page.goto("/riders/R501");
  const box = page.getByTestId("live-rider-card-block");
  await expect(box.getByRole("alert")).toBeVisible();
  const before = reads;
  await box.getByLabel("Reason", { exact: true }).fill("Called support");
  await box.getByRole("button", { name: "Unblock" }).click();
  await expect.poll(() => reads).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  return box;
}

test("after Unblock the sentence stays, the block and its button are gone", async ({ page }) => {
  const box = await start(page);
  await expect(box.getByRole("status")).toHaveText("Unblocked. The rider can pay by card again.");
  await expect(box.getByRole("alert")).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Unblock" })).toHaveCount(0);
});

test("another rider's page does not show it, and a page opened again neither", async ({ page }) => {
  await start(page);
  await page.evaluate(() => { history.pushState({}, "", "/riders/R502"); dispatchEvent(new PopStateEvent("popstate")); });
  await expect(page.getByRole("heading", { name: /Omar/ }).first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("live-rider-card-block")).toHaveCount(0);
  await page.goto("/riders/R501");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("live-rider-card-block")).toHaveCount(0);
});

test("a refused Unblock never says Unblocked, the block stays", async ({ page }) => {
  const box = await start(page, true);
  await expect(box.getByRole("status")).not.toContainText("Unblocked");
  await expect(box.getByRole("alert")).toBeVisible();
});
