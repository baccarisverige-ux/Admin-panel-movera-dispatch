import { expect, test, type Page } from "@playwright/test";
import { DRIVER, FLEET, OWNER, RIDERS, VEHICLE, fakeTripServer, signIn } from "./live-fake";

/**
 * A person or a car that is not among the rows the panel has loaded is asked for by its id before the page says it is
 * not found; the Onboarding queue reads every waiting account, not only those among the first drivers.
 */
const CORS = { "access-control-allow-origin": "*", "content-type": "application/json" };
const answer = (page: Page, pattern: RegExp, status: number, body: unknown) =>
  page.route(pattern, (route) => (route.request().method() === "GET" ? route.fulfill({ status, headers: CORS, body: JSON.stringify(body) }) : route.fallback()));

/** The lists send their first page without the one we open; a search with `q` still finds it, among others. */
async function hide(page: Page, list: "riders" | "vehicles" | "fleets", others: unknown[], found: unknown[]) {
  await page.route(new RegExp(`/api/v1/admin/${list}\\?|/api/v1/admin/${list}$`), (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const q = new URL(route.request().url()).searchParams.get("q");
    return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ items: q ? found : others, nextCursor: q ? null : "50", total: 51 }) });
  });
}
const NIKO = { ...RIDERS[0], riderId: "R900", firstName: "Niko" };
const LIKE = { ...RIDERS[0], riderId: "R9001", firstName: "Other" };

test("rider page: a rider outside the loaded list is found by id; only the row with exactly that id", async ({ page }) => {
  await fakeTripServer(page);
  await hide(page, "riders", [RIDERS[0]], [LIKE, NIKO]);
  await signIn(page);
  await page.goto("/riders/R900");
  await expect(page.getByRole("heading", { name: /Niko/ }).first()).toBeVisible();
  await expect(page.getByTestId("record-missing")).toHaveCount(0);
});

test("rider page: not found only after the server said so", async ({ page }) => {
  await fakeTripServer(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/api\/v1\/admin\/riders\?.*q=R900/, async (route) => { await held; await route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ items: [LIKE], nextCursor: null }) }); });
  await signIn(page);
  await page.goto("/riders/R900");
  await expect(page.getByText("Loading rider.")).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.getByTestId("record-missing")).toHaveCount(0);
  release();
  await expect(page.getByTestId("record-missing")).toBeVisible();
});

test("vehicle page: a car outside the loaded list is found by id; a read that failed says so, never not found", async ({ page }) => {
  await fakeTripServer(page);
  await hide(page, "vehicles", [VEHICLE], [{ ...VEHICLE, vehicleId: "V90", plate: "XYZ 789" }]);
  await signIn(page);
  await page.goto("/vehicles/V90");
  await expect(page.getByText("XYZ 789").first()).toBeVisible();
  await page.route(/\/api\/v1\/admin\/vehicles\?.*q=V91/, (route) => route.fulfill({ status: 500, headers: CORS, body: JSON.stringify({ code: "internal", message: "x", requestId: "r", retryable: false }) }));
  await page.goto("/vehicles/V91");
  await expect(page.locator(".live-error").first()).toBeVisible();
  await expect(page.getByTestId("record-missing")).toHaveCount(0);
});

const FAR = { ...FLEET, fleetId: "F9", ownerDriverId: "D9000", ownerName: "Lena Far", name: "Far Taxi AB" };
const FAR_OWNER = { ...OWNER, driverId: "D9000", firstName: "Lena", lastName: "Far", fleet: { ...OWNER.fleet, fleetId: "F9", name: "Far Taxi AB" } };
test("fleet owner page: an owner whose fleet is outside the loaded list is read by id, with the fleet", async ({ page }) => {
  await fakeTripServer(page);
  await hide(page, "fleets", [FLEET], []);
  await answer(page, /\/api\/v1\/admin\/drivers\/D9000$/, 200, FAR_OWNER);
  await answer(page, /\/api\/v1\/admin\/fleets\/F9$/, 200, { fleet: FAR, drivers: [], vehicles: [], invitations: [] });
  await signIn(page);
  await page.goto("/fleets/D9000");
  await expect(page.getByRole("heading", { name: /Lena Far/ }).first()).toBeVisible();
  await expect(page.getByText("Far Taxi AB").first()).toBeVisible();
});

test("fleet owner page: another zone's owner says outside your zones; a driver who owns no fleet is not found", async ({ page }) => {
  await fakeTripServer(page);
  await answer(page, /\/api\/v1\/admin\/drivers\/D9000$/, 403, { code: "forbidden", reason: "zone_out_of_scope", message: "No", requestId: "r", retryable: false });
  await signIn(page);
  await page.goto("/fleets/D9000");
  await expect(page.locator(".live-error").first()).toContainText("outside your zones");
  await expect(page.getByTestId("record-missing")).toHaveCount(0);
  await page.goto("/fleets/D1001");
  await expect(page.getByTestId("record-missing")).toBeVisible();
});

test("onboarding queue: 60 waiting accounts behind 50 others are all there, and the number says 60", async ({ page }) => {
  const many = (count: number, from: number, accountStatus: string) => Array.from({ length: count }, (_, at) => ({ ...DRIVER, driverId: `D${from + at}`, firstName: `N${from + at}`, accountStatus, documents: [], fleet: undefined }));
  const drivers = [...many(50, 2000, "active"), ...many(30, 3000, "pending"), ...many(30, 4000, "on_hold")];
  await fakeTripServer(page);
  // Like the server: accountStatus may stand more than once, at most 50 rows a call here.
  await page.route(/\/api\/v1\/admin\/drivers(\?|$)/, (route) => {
    const query = new URL(route.request().url()).searchParams;
    const asked = query.getAll("accountStatus");
    const all = drivers.filter((row) => !asked.length || asked.includes(row.accountStatus));
    const start = Number(query.get("cursor") ?? 0);
    return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ items: all.slice(start, start + 50), nextCursor: start + 50 < all.length ? String(start + 50) : null, ...(query.get("total") === "false" ? {} : { total: all.length }) }) });
  });
  await signIn(page);
  await page.goto("/onboarding");
  const board = page.getByTestId("live-onboarding");
  await expect(board).toContainText("60 accounts not active yet");
  // The table shows 25 a page; it holds all 60 of them.
  await expect(board).toContainText("60 rows · page 1 of 3");
});
