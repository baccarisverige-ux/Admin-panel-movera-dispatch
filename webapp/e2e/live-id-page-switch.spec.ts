import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, DRIVER, fakeTripServer, signIn } from "./live-fake";

/**
 * Release session 10:45 (row L-ADMIN-DETAIL-PAGE-KEPT; L's find on 50162f7e, the same shape as the trip page): every
 * page with an id in its path is one route, and React kept the page when only the id changed (a link, the support
 * dock or Back from record A to record B). A's typed wallet credit, note or payout must never stay on B, where one
 * press would give it to B; every such page is a new page after a move.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const PERMS = { permissions: [...ADMIN.permissions, "finance.read", "finance.edit"] };
/** An in-app move, as a link does (no page load). */
const moveTo = (page: Page, path: string) => page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, path);
test.setTimeout(120_000);
/** A second plain driver (not a fleet owner: the same page layout as A). */
const OTHER = { ...DRIVER, driverId: "D1002", firstName: "Ada", lastName: "Berg", phone: "+46700000002" };

test("rider A's typed wallet credit does not stay when the admin moves to rider B", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PERMS });
  await signIn(page);
  await page.goto("/riders/R502?tab=wallet");
  await expect(page.getByTestId("live-wallet-credit")).toBeVisible();
  await moveTo(page, "/riders/R501?tab=wallet");
  await expect(page.getByText("R501").first()).toBeVisible();
  await page.getByTestId("live-wallet-credit").getByLabel("Wallet amount").fill("150");
  await moveTo(page, "/riders/R502?tab=wallet");
  await expect(page.getByText("R502").first()).toBeVisible();
  await expect(page.getByTestId("live-wallet-credit").getByLabel("Wallet amount")).toHaveValue("");
});


test("driver A's typed payout adjustment does not stay when the admin moves to driver B", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PERMS, drivers: [{ ...DRIVER }, { ...OTHER }] as never });
  await page.route(`${API}/api/v1/admin/payouts?**`, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : json(route, 200, { items: [], nextCursor: null })));
  await page.route(`${API}/api/v1/admin/drivers/*/payout-adjustments`, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : json(route, 200, { items: [] })));
  await signIn(page);
  // B opened first: its read is cached, so the move back to B shows no "Loading driver." that would rebuild the boxes.
  await page.goto(`/drivers/${OTHER.driverId}`);
  await expect(page.getByTestId("driver-payouts")).toBeVisible();
  await moveTo(page, `/drivers/${DRIVER.driverId}`);
  await expect(page.getByText(DRIVER.driverId).first()).toBeVisible();
  const box = page.getByTestId("driver-payouts");
  await box.getByLabel("Amount").fill("250");
  await box.getByLabel("Reason").fill(`For ${DRIVER.driverId}`);
  await expect(box.getByLabel("Amount")).toHaveValue("250");
  await moveTo(page, `/drivers/${OTHER.driverId}`);
  await expect(page.getByText(OTHER.driverId).first()).toBeVisible();
  await expect(page.getByTestId("driver-payouts").getByLabel("Amount")).toHaveValue("");
  await expect(page.getByTestId("driver-payouts").getByLabel("Reason")).toHaveValue("");
});

test("driver A's typed private note is not on driver B", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PERMS, drivers: [{ ...DRIVER }, { ...OTHER }] as never });
  await signIn(page);
  await page.goto(`/drivers/${OTHER.driverId}?tab=notes`);
  await expect(page.getByLabel(/Private internal note/)).toBeVisible();
  await moveTo(page, `/drivers/${DRIVER.driverId}?tab=notes`);
  await expect(page.getByText(DRIVER.driverId).first()).toBeVisible();
  await page.getByLabel(/Private internal note/).fill(`About ${DRIVER.driverId}`);
  await moveTo(page, `/drivers/${OTHER.driverId}?tab=notes`);
  await expect(page.getByText(OTHER.driverId).first()).toBeVisible();
  await expect(page.getByLabel(/Private internal note/)).toHaveValue("");
});


/**
 * Release session 10:45 (row L-ADMIN-DETAIL-PAGE-KEPT): every page with an id is a NEW page after a move to another
 * id. Each heading of the page gets a mark; after the move no marked heading may be left (the shell has none there).
 */
for (const [from, to] of [
  ["/payments/payX1", "/payments/payX2"], ["/payouts/POX1", "/payouts/POX2"], ["/riders/RX1", "/riders/RX2"], ["/drivers/DX1", "/drivers/DX2"], ["/fleets/FX1", "/fleets/FX2"], ["/vehicles/VX1", "/vehicles/VX2"], ["/reservations/TX1", "/reservations/TX2"], ["/zones/ZX1", "/zones/ZX2"], ["/tickets/TKX1", "/tickets/TKX2"], ["/incidents/incX1", "/incidents/incX2"], ["/team/admX1", "/team/admX2"]
] as const) {
  test(`${from.split("/")[1]}: a move to another id gives a new page`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await fakeTripServer(page, { admin: { role: "super", permissions: [...PERMS.permissions, "settings.read", "payments.refund", "approval.decide", "support.read", "support.reply", "incidents.read", "team.read", "admins.read"] } });
    await signIn(page);
    await page.goto(from);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    const marked = await page.evaluate(() => {
      let n = 0;
      // The page's own headings: the shell's lines inside #content (alarm sound, reconnecting, icons) may stay.
      for (const el of document.querySelectorAll("#content h1, #content h2, #content h3")) { (el as unknown as { __old?: boolean }).__old = true; n += 1; }
      return n;
    });
    expect(marked, "the page drew something").toBeGreaterThan(0);
    await moveTo(page, to);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    const left = await page.evaluate(() => [...document.querySelectorAll("#content *")].filter((el) => (el as unknown as { __old?: boolean }).__old).length);
    expect(left).toBe(0);
  });
}
