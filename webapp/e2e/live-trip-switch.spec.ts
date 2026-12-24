import { expect, test, type Page } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Leading session 2026-12-24 10:16 (the race N2 found in the driver app, read in the admin): the trip page is one
 * route (trips/:tripId). Moving from trip A to trip B inside the app (the alert bell, the support dock, Back) must
 * never carry A's typed refund into B, and an answer for A that comes late must never clear B's box or show on B.
 */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "dispatch.edit", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "approval.decide"];
const trip = (tripId: string) => ({ ...COMPLETED_TRIP, tripId, paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } });

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [trip("T2008"), trip("T2009")] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  await signIn(page, "Dashboard");
  return state;
}
/** An in-app move, as a link of the bell or the dock does (no page load). */
const moveTo = (page: Page, path: string) => page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, path);

test("trip A's typed refund does not stay in the box when the admin moves to trip B", async ({ page }) => {
  await open(page);
  await page.goto("/trips/T2008");
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill("10");
  await money.getByLabel("Why", { exact: true }).fill("Case of T2008");
  await moveTo(page, "/trips/T2009");
  await expect(page.getByText("T2009").first()).toBeVisible();
  await expect(page.getByTestId("live-trip-money").getByLabel("Refund amount")).toHaveValue("");
  await expect(page.getByTestId("live-trip-money").getByLabel("Why", { exact: true })).toHaveValue("");
});

test("a late answer for trip A does not clear trip B's box or show its notice on B", async ({ page }) => {
  const state = await open(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`${API}/api/v1/admin/trips/T2008/refund`, async (route) => { await held; await route.fallback(); });
  await page.goto("/trips/T2008");
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill("10");
  await money.getByLabel("Why", { exact: true }).fill("Case of T2008");
  await money.getByLabel("Goodwill").check();
  await money.getByRole("button", { name: "Give money back" }).click();
  await moveTo(page, "/trips/T2009");
  await expect(page.getByText("T2009").first()).toBeVisible();
  const other = page.getByTestId("live-trip-money");
  await other.getByLabel("Refund amount").fill("7");
  release();
  await expect.poll(() => state.calls.filter((c) => c.method === "POST" && c.path.endsWith("/trips/T2008/refund")).length).toBe(1);
  await page.waitForTimeout(500);
  await expect(other.getByLabel("Refund amount")).toHaveValue("7");
  await expect(other.getByText("Refund made")).toHaveCount(0);
});

