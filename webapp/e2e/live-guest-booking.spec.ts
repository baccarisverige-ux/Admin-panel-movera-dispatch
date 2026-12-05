import { expect, test, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.205 (contract.json#guestBooking; Fable guest booking admin step): "For <guest>" beside the account holder on the
 * ride list, the ride detail and the ratings; the chat list's guest-ride marker; the name is plain text everywhere.
 * GUEST_SHOTS=<dir> saves the review screenshots.
 */
const SHOTS = process.env.GUEST_SHOTS;
const HEADERS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "content-type": "application/json" };
const ALL = { admin: { permissions: [...ADMIN.permissions, "support.reply", "support.read", "settings.read", "settings.publish", "incidents.read"] } };
const HOSTILE = `<img src=x onerror="window.__pwned=1">Zoë`;

async function guestServer(page: Parameters<typeof fakeTripServer>[0]) {
  const state = await fakeTripServer(page, ALL as never);
  state.trips = state.trips.map((t) => (t["tripId"] === "T2001" ? { ...t, guestName: "Zoë Quellwater" } : t["tripId"] === "T2002" ? { ...t, guestName: HOSTILE } : t));
  state.ratings = (state.ratings ?? []).map((r) => (r["tripId"] === "T2001" ? { ...r, guestName: "Zoë Quellwater" } : r));
  return state;
}

test("ride list and detail: For <guest> beside the rider; an ordinary ride shows nothing extra; markup is shown as text", async ({ page }) => {
  await guestServer(page);
  await signIn(page);
  await page.goto("/trips");
  const row = page.getByRole("row").filter({ hasText: "T2001" });
  await expect(row).toContainText("Ida");
  await expect(row.getByTestId("trip-guest-line")).toHaveText("For Zoë Quellwater");
  await expect(page.getByRole("row").filter({ hasText: "T2003" }).getByTestId("trip-guest-line")).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "T2002" }).getByTestId("trip-guest-line")).toHaveText(`For ${HOSTILE}`);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  if (SHOTS) await row.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-ride-list.png`, fullPage: false });
  await page.goto(`/trips/${COMPLETED_TRIP.tripId}`);
  await expect(page.getByTestId("trip-guest")).toHaveText("For Zoë Quellwater");
  if (SHOTS) await page.getByTestId("trip-guest").scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-ride-detail.png`, fullPage: false });
  await page.goto("/trips/T2003");
  await expect(page.getByText("T2003").first()).toBeVisible();
  await expect(page.getByTestId("trip-guest")).toHaveCount(0);
});

test("ratings: the rating stays with the rider, For <guest> beside it", async ({ page }) => {
  await guestServer(page);
  await signIn(page);
  await page.goto("/reviews");
  const list = page.getByRole("list", { name: "Reviews" });
  await expect(list.getByTestId("review-guest").first()).toHaveText("For Zoë Quellwater");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-ratings.png`, fullPage: false });
});

test("chat list: the rider stays, a guest ride is marked", async ({ page }) => {
  await guestServer(page);
  await page.route(`${API}/api/v1/admin/chats*`, async (route: Route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: HEADERS });
    const items = [
      { tripId: "T2002", zoneId: "Z001", status: "in_trip", riderFirstName: "Ida", driverFirstName: "Anna", guestRide: true, messageCount: 1, lastMessageAt: "2026-10-26T09:20:00Z", lastFrom: "rider" },
      { tripId: "T2004", zoneId: "Z001", status: "in_trip", riderFirstName: "Omar", driverFirstName: "Anna", messageCount: 1, lastMessageAt: "2026-10-26T09:10:00Z", lastFrom: "rider" },
    ];
    return route.fulfill({ status: 200, headers: HEADERS, body: JSON.stringify({ items, nextCursor: null }) });
  });
  await signIn(page);
  await page.goto("/chat");
  const trips = page.getByTestId("live-chat-trips");
  await expect(trips.getByRole("listitem").filter({ hasText: "Ida" }).getByTestId("chat-guest-ride")).toHaveText("Guest ride");
  await expect(trips.getByRole("listitem").filter({ hasText: "Omar" }).getByTestId("chat-guest-ride")).toHaveCount(0);
});
