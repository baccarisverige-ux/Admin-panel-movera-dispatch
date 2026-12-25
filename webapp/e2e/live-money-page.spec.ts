import { expect, test, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * M17: "Save driver pay" on a running ride above the maximum waits for a second admin (202), or asks the only admin for
 * their code (403 second_factor_required), as the ended-ride change does.
 * M14: a payment is printed in the server's currency, also when its trip is not in the loaded trips.
 * M13: Payments has "Load more", and the totals say that they are of the loaded payments while there are more.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const PERMS = [...ADMIN.permissions, "settings.read", "dispatch.edit", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "approval.decide"];
const ON_TRIP = { ...ACTIVE_TRIP, tripId: "T2028", driverId: "D1001", driver: COMPLETED_TRIP.driver };
const LIMIT = 200000;

async function runningRide(page: Page, held: "pending" | "only_admin") {
  const posts: Record<string, unknown>[] = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { permissions: PERMS }, trips: [structuredClone(ON_TRIP)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(req.url()).pathname;
    if (path === "/api/v1/admin/auth/totp" && req.method() === "GET") return json(route, 200, { enrolled: true, enrolledAt: "2026-12-16T09:00:00Z", recoveryCodesLeft: 10, required: false });
    if (!(req.method() === "POST" && path.endsWith("/trips/T2028/adjust"))) return route.fallback();
    const body = req.postDataJSON() as Record<string, unknown>;
    posts.push(body);
    const over = (body.driverPay as { amountMinor: number }).amountMinor > LIMIT;
    if (over && body.approvalAware !== true) return json(route, 409, { code: "conflict", reason: "admin_update_required", message: "This amount needs a second admin. Reload the admin panel to send it for approval.", requestId: "r-409", retryable: false });
    if (over && held === "pending") return json(route, 202, { status: "pending_approval", approvalId: "apr_9" });
    if (over && !body.secondFactor) return json(route, 403, { code: "forbidden", reason: "second_factor_required", message: "This amount is over the limit. Enter your two-step sign-in code to approve it yourself.", requestId: "r-403", retryable: false });
    return json(route, 200, { ...ON_TRIP, version: ON_TRIP.version + 1 });
  });
  await signIn(page, "Dashboard");
  await page.goto("/trips/T2028");
  return posts;
}

async function saveDriverPay(page: Page, amount: string) {
  await page.getByLabel("Driver pay", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Save driver pay" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
}

test("M17: above the maximum the running ride's driver pay waits for a second admin", async ({ page }) => {
  const posts = await runningRide(page, "pending");
  await saveDriverPay(page, "2500");
  await expect(page.getByText("Waiting for a second admin to approve.").first()).toBeVisible();
  await expect(page.getByText("Driver pay saved.")).toHaveCount(0);
  await expect(page.getByTestId("self-approve")).toHaveCount(0);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ expectedVersion: ON_TRIP.version, driverPay: { amountMinor: 250000, currency: "SEK" }, approvalAware: true });
});

test("M17: the only admin gets the code box on the trip page and it sends the same pay once with the code", async ({ page }) => {
  const posts = await runningRide(page, "only_admin");
  await saveDriverPay(page, "2500");
  const self = page.getByTestId("self-approve");
  await expect(self).toHaveCount(1);
  await self.getByLabel("Reason").fill("Long detour");
  await self.getByLabel("Your two-step code (only admin)").fill("654321");
  await self.getByRole("button", { name: "Approve it myself" }).dblclick();
  await expect(self).toContainText("Driver pay saved. The rider pays the same.");
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual({ expectedVersion: ON_TRIP.version, driverPay: { amountMinor: 250000, currency: "SEK" }, reason: "Long detour", approvalAware: true, secondFactor: { totpCode: "654321" } });
});

test("M17: within the maximum the pay is saved at once, with no code box", async ({ page }) => {
  const posts = await runningRide(page, "only_admin");
  await saveDriverPay(page, "150");
  await expect(page.getByText("Driver pay saved. The rider pays the same.").first()).toBeVisible();
  await expect(page.getByTestId("self-approve")).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

const payment = (n: number, amountMinor = 10000, currency = "SEK", status = "captured") => ({ paymentId: `pay_N${n}`, tripId: `N${n}`, amount: { amountMinor, currency }, method: "card", purpose: "trip", status, createdAt: "2026-12-01T10:00:00Z" });

/** Payments served in pages of the asked limit, by status, as the server does. */
async function payments(page: Page, all: ReturnType<typeof payment>[]) {
  await fakeTripServer(page, { admin: { permissions: PERMS } });
  await page.route(new RegExp(`${API}/api/v1/admin/payments\\?`), (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const q = new URL(route.request().url()).searchParams;
    const rows = all.filter((row) => !q.get("status") || row.status === q.get("status"));
    const start = Number(q.get("cursor") ?? 0);
    const end = start + Number(q.get("limit"));
    return json(route, 200, { items: rows.slice(start, end), nextCursor: end < rows.length ? String(end) : null, ...(start || q.get("total") === "false" ? {} : { total: rows.length }) });
  });
  await signIn(page);
}

test("M14: a payment whose trip is not loaded is printed in the server's currency", async ({ page }) => {
  await payments(page, [payment(1, 1250, "EUR"), payment(2, 12500, "TND")]);
  await page.goto("/payments/pay_N1");
  await expect(page.locator(".pm-page header")).toContainText("12,50 €");
  await expect(page.locator(".pm-page")).not.toContainText(/\d kr/);
  await page.goto("/payments/pay_N2");
  await expect(page.locator(".pm-page header")).toContainText("12.500 DT");
  await expect(page.locator(".pm-page")).not.toContainText(/\d kr/);
  await page.goto("/payments");
  await expect(page.getByRole("row", { name: /pay N1/ })).toContainText("12,50 €");
  await expect(page.getByRole("row", { name: /pay N2/ })).toContainText("12.500 DT");
});

test("M13: Load more reads the next payments; the totals say what they count until every payment is loaded", async ({ page }) => {
  await payments(page, Array.from({ length: 60 }, (_, index) => payment(index)));
  await page.goto("/payments");
  const note = page.getByTestId("payments-loaded-note");
  await expect(note).toHaveText("Totals of the 50 payments loaded, not of all payments.");
  await expect(page.getByTestId("list-count-payments")).toHaveText("50 of 60");
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByTestId("list-count-payments")).toHaveText("60 of 60");
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  await expect(note).toHaveCount(0);
  await page.getByLabel("Status on the server").selectOption("failed");
  await expect(note).toHaveText("Totals of the 0 payments loaded, not of all payments.");
});

test("M13: the Numbers tab says the same of its totals", async ({ page }) => {
  await payments(page, Array.from({ length: 60 }, (_, index) => payment(index)));
  await page.goto("/payments?tab=numbers");
  await expect(page.getByTestId("payments-loaded-note")).toHaveText("Totals of the 50 payments loaded, not of all payments.");
});

test("M13: the status picked on Payments does not follow to the Dashboard's failed payments", async ({ page }) => {
  await payments(page, [payment(1), payment(2, 10000, "SEK", "failed")]);
  await page.goto("/payments");
  await expect(page.getByRole("row", { name: /pay N2/ })).toBeVisible();
  await page.getByLabel("Status on the server").selectOption("captured");
  await expect(page.getByRole("row", { name: /pay N2/ })).toHaveCount(0);
  const read = page.waitForRequest((request) => /\/admin\/payments\?/.test(request.url()) && !request.url().includes("status="));
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await read;
});
