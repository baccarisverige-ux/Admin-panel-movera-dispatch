import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, DRIVER, fakeTripServer, signIn } from "./live-fake";

/**
 * L's find on 50162f7e (the same shape as the trip page): drivers/:driverId and riders/:riderId are one route each,
 * and React kept the page when only the id changed (a link, the support dock or Back from person A to person B). A's
 * typed wallet credit or payout adjustment must never stay in B's box, where one press would give it to B.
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
