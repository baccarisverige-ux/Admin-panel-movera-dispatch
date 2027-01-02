import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.226 P1 step 4 A7 (contract.json#adminApproval): every refund call site handles the held answer. A 202
 * { status: "pending_approval" } shows "waiting for a second admin", NEVER the done text (nothing moved); a 403
 * second_factor_required (the only admin) shows the error and the "Approve it myself" code field, which resends the
 * same call ONCE with secondFactor. Screenshots (sv) in docs/gates/second-approval/.
 */
const SHOTS = "docs/gates/second-approval";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "dispatch.edit", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "approval.decide"];
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(300000), moneySplit: { riderPaid: SEK(300000), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };
type Held = "pending" | "only_admin";
type Post = { path: string; body: Record<string, unknown> };

/** The second-approval answers on top of the trip fake: no secondFactor = held (202) or 403 for the only admin. */
async function holdRefunds(page: Page, held: Held) {
  const posts: Post[] = [];
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(req.url()).pathname;
    if (path === "/api/v1/admin/payments/second-approval" && req.method() === "GET") return json(route, 200, { on: true, maxMinor: { SEK: 200000, EUR: 18000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000 } } });
    if (path === "/api/v1/admin/auth/totp" && req.method() === "GET") return json(route, 200, { enrolled: true, enrolledAt: "2026-12-16T09:00:00Z", recoveryCodesLeft: 10, required: false });
    const money = req.method() === "POST" && (/\/trips\/[^/]+\/refund$/.test(path) || /\/refunds\/[^/]+\/paid$/.test(path));
    if (!money) return route.fallback();
    const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    posts.push({ path, body });
    if (body.secondFactor) return route.fallback(); // the fake makes the refund / marks it paid
    if (held === "pending") return json(route, 202, { status: "pending_approval", approvalId: "apr_9" });
    return json(route, 403, { code: "forbidden", reason: "second_factor_required", message: "This amount is over the limit. Enter your two-step sign-in code to approve it yourself.", requestId: "r-403", retryable: false });
  });
  return posts;
}

async function open(page: Page, path: string, held: Held, language?: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await fakeTripServer(page, { admin: { permissions: PERMS, ...(language ? { language } : {}) }, trips: [structuredClone(FINISHED)] as never, riders: [{ ...RIDERS[0] }, { ...RIDERS[1] }] });
  await fakeSettings(page);
  const posts = await holdRefunds(page, held);
  if (language) {
    await page.goto("/");
    await page.locator('input[type="email"]').fill("owner@movera.se");
    await page.locator('input[type="password"]').fill("correct-horse");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  } else await signIn(page, "Dashboard");
  await page.goto(path);
  return { state, posts };
}

test.describe("sv", () => {
  test.use({ locale: "sv-SE" });
  test("trip page (sv): a held refund says it waits, never Refund made; no code field (the server did not ask for one)", async ({ page }) => {
    const { posts } = await open(page, "/trips/T2008", "pending", "sv");
    const money = page.getByTestId("live-trip-money");
    await money.getByLabel("Återbetalningsbelopp").fill("2500");
    await money.getByLabel("Varför", { exact: true }).fill("Fel rutt");
    await money.getByLabel("Moveras fel").check();
    await money.getByRole("button", { name: "Ge tillbaka pengar" }).click();
    await expect(money.getByRole("status").first()).toContainText("Över gränsen: väntar på en andra administratör.");
    await expect(money).not.toContainText("Återbetalning gjord");
    await money.screenshot({ path: `${SHOTS}/sv-3-held.png` });
    // v0.18.226 Part B (Fable condition): the only admin's code field shows only when the server asks for it.
    await expect(money.getByTestId("self-approve")).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body.secondFactor).toBeUndefined();
  });
  test("trip page (sv): 403 second_factor_required opens the code field on the refund only", async ({ page }) => {
    const { posts } = await open(page, "/trips/T2008", "only_admin", "sv");
    const money = page.getByTestId("live-trip-money");
    await money.getByLabel("Återbetalningsbelopp").fill("2500");
    await money.getByLabel("Varför", { exact: true }).fill("Fel rutt");
    await money.getByLabel("Moveras fel").check();
    await money.getByRole("button", { name: "Ge tillbaka pengar" }).click();
    const self = money.getByTestId("self-approve");
    await expect(self).toHaveCount(1);
    await self.getByLabel("Din tvåstegskod (enda administratör)").fill("123456");
    await money.screenshot({ path: `${SHOTS}/sv-4-code.png` });
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body.secondFactor).toBeUndefined();
  });
});

test("trip page: 403 second_factor_required shows the error and the code field; the code resends ONCE with secondFactor", async ({ page }) => {
  const { posts } = await open(page, "/trips/T2008", "only_admin");
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill("250");
  await money.getByLabel("Why", { exact: true }).fill("Detour");
  await money.getByLabel("Goodwill").check();
  await money.getByRole("button", { name: "Give money back" }).click();
  await expect(money).toContainText("This amount is over the limit. Enter your two-step sign-in code to approve it yourself.");
  await expect(money).not.toContainText("Refund made");
  const self = money.getByTestId("self-approve");
  await expect(self).toHaveCount(1); // only on the refund the admin filled in, not on the driver pay box
  await self.getByLabel("Your two-step code (only admin)").fill("654321");
  await self.getByRole("button", { name: "Approve it myself" }).dblclick();
  await expect(self).toContainText("Refund made: 250,00 kr.");
  const withCode = posts.filter((post) => post.body.secondFactor);
  expect(withCode).toHaveLength(1);
  expect(withCode[0]!.body).toMatchObject({ amount: SEK(25000), reason: "Detour", reasonCode: "goodwill", secondFactor: { totpCode: "654321" } });
});

test("payouts: a held Mark as paid says it waits, never Refund marked as paid; no code field", async ({ page }) => {
  await open(page, "/payouts", "pending");
  const refunds = page.getByTestId("live-refunds-to-send");
  await expect(refunds).toContainText("Lea");
  await refunds.getByRole("button", { name: "Mark as paid" }).click();
  await expect(page.getByText("Over the limit: waiting for a second admin.")).toBeVisible();
  await expect(page.getByText("Refund marked as paid.")).toHaveCount(0);
  await expect(refunds.getByTestId("self-approve")).toHaveCount(0);
});

test("payouts: 403 second_factor_required on Mark as paid opens the code; it resends with secondFactor", async ({ page }) => {
  const { posts } = await open(page, "/payouts", "only_admin");
  const refunds = page.getByTestId("live-refunds-to-send");
  await expect(refunds).toContainText("Lea");
  await refunds.getByRole("button", { name: "Mark as paid" }).click();
  const self = refunds.getByTestId("self-approve");
  await self.getByLabel("Your two-step code (only admin)").fill("ABCDE-12345");
  await self.getByRole("button", { name: "Approve it myself" }).click();
  await expect.poll(() => posts.filter((post) => post.body.secondFactor).map((post) => post.body.secondFactor)).toEqual([{ recoveryCode: "ABCDE-12345" }]);
});

test("refund dialog: a held refund says it waits, never Refund made, and offers no code (the server did not ask)", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: PERMS } });
  const posts = await holdRefunds(page, "pending");
  await signIn(page);
  await page.goto("/trips/T2001");
  await page.getByRole("button", { name: "Refund", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Refund trip" });
  await dialog.getByLabel("Amount (kr)").fill("120");
  await dialog.getByLabel("Reason (required)").fill("Long way");
  await dialog.getByLabel("Goodwill").check();
  await dialog.getByRole("button", { name: "Refund", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Over the limit" })).toContainText("Over the limit: waiting for a second admin.");
  await expect(page.getByText(/Refund made/)).toHaveCount(0);
  await expect(page.getByTestId("self-approve")).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

/** ORDER 30: the ride changes at the self-approve press: the server refuses the old version and nothing moves. */
async function changedAtPress(page: Page, state: { trips: unknown[] }, refundedBefore: number) {
  const sent: Array<{ version: unknown; code: boolean }> = [];
  const w = { sent, hold: false, go: () => {} };
  await page.route(`${API}/api/v1/admin/trips/T2008**`, async (route) => {
    const req = route.request();
    const ride = state.trips.find((trip) => (trip as { tripId: string }).tripId === "T2008") as { version: number; paymentStatus: string; moneySplit: { refunded: { amountMinor: number } } };
    if (req.method() === "GET" && w.hold) await new Promise<void>((done) => { w.go = done; });
    if (req.method() !== "POST" || !new URL(req.url()).pathname.endsWith("/refund")) return route.fallback();
    const body = req.postDataJSON() as { expectedVersion: number; secondFactor?: unknown };
    sent.push({ version: body.expectedVersion, code: Boolean(body.secondFactor) });
    if (!body.secondFactor || sent.filter((one) => one.code).length > 1) return route.fallback();
    ride.version += 1;
    ride.moneySplit.refunded = SEK(refundedBefore);
    w.hold = true;
    return json(route, 409, { code: "version_mismatch", message: "Stale version.", requestId: "r-409", retryable: false });
  });
  return w;
}

test("trip page: the ride changed at the self-approve press: it is read again first, the new amounts stand there, and the next press carries the new version", async ({ page }) => {
  const { state } = await open(page, "/trips/T2008", "only_admin");
  const w = await changedAtPress(page, state, 70000);
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill("250");
  await money.getByLabel("Why", { exact: true }).fill("Detour");
  await money.getByLabel("Goodwill").check();
  await money.getByRole("button", { name: "Give money back" }).click();
  const self = money.getByTestId("self-approve");
  await self.getByLabel("Your two-step code (only admin)").fill("654321");
  const press = self.getByRole("button", { name: "Approve it myself" });
  await press.click();
  await expect.poll(() => w.sent.length).toBe(2);
  await page.waitForTimeout(500);
  await expect(press, "not before the ride is read again").toBeDisabled();
  w.hold = false; w.go();
  await expect(self).toContainText("Someone else changed this record. It was reloaded; check it and try again.");
  await expect(money.getByTestId("trip-who-gets-what")).toContainText("Refunded: 700,00 kr");
  await press.click();
  await expect(self).toContainText("Refund made: 250,00 kr.");
  const [first, second] = w.sent.filter((one) => one.code);
  expect(second!.version).toBe((first!.version as number) + 1);
});

test("refund dialog: the ride changed at the self-approve press: it is read again first, and the next press carries the new version", async ({ page }) => {
  const { state } = await open(page, "/trips/T2008", "only_admin");
  const w = await changedAtPress(page, state, 70000);
  let first = true;
  await page.route(`${API}/api/v1/admin/trips/T2008/refund`, async (route) => {
    if (route.request().method() !== "POST" || !first) return route.fallback();
    first = false;
    return json(route, 202, { status: "pending_approval", approvalId: "apr_9" });
  });
  for (const answer of ["Over the limit: waiting for a second admin.", "This amount is over the limit."]) {
    await page.getByRole("button", { name: "Refund", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Refund trip" });
    await dialog.getByLabel("Amount (kr)").fill("250");
    await dialog.getByLabel("Reason (required)").fill("Detour");
    await dialog.getByLabel("Goodwill").check();
    await dialog.getByRole("button", { name: "Refund", exact: true }).click();
    await expect(page.getByText(answer).first()).toBeVisible();
    if (await dialog.count()) await dialog.getByRole("button", { name: /^(Close|Cancel|Go back)$/ }).first().click();
    await expect(dialog).toHaveCount(0);
  }
  const self = page.getByTestId("self-approve").first();
  await self.getByLabel("Your two-step code (only admin)").fill("654321");
  const press = self.getByRole("button", { name: "Approve it myself" });
  await press.click();
  await expect.poll(() => w.hold).toBe(true);
  await page.waitForTimeout(500);
  await expect(press, "not before the ride is read again").toBeDisabled();
  w.hold = false; w.go();
  await expect(self).toContainText("Someone else changed this record. It was reloaded; check it and try again.");
  await press.click();
  await expect(self).toContainText("Refund made: 250,00 kr.");
  const coded = w.sent.filter((one) => one.code);
  expect(coded[1]!.version).toBe((coded[0]!.version as number) + 1);
});
