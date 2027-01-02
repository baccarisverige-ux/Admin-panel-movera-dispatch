import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/** The card payments of a rider's fees after every answer on a refund: the list is read again and the words of the answer stay to be read. */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
type Pay = { tripId: string; paymentIntentId: string; amount: ReturnType<typeof SEK>; status: string; createdAt: string; paidAt: string; paidTwice?: boolean; overpaid?: ReturnType<typeof SEK> };
const ONE: Pay = { tripId: "T9", paymentIntentId: "pi_one", amount: SEK(20000), status: "succeeded", createdAt: "2026-12-14T10:00:00Z", paidAt: "2026-12-14T10:00:00Z" };
const TWICE: Pay = { ...ONE, paymentIntentId: "pi_twice", createdAt: "2026-12-14T10:01:00Z", paidAt: "2026-12-14T10:01:00Z", paidTwice: true, overpaid: SEK(20000) };
const error = (reason: string | undefined, code: string) => ({ code, ...(reason ? { reason } : {}), message: "Refused.", requestId: "r", retryable: false });

/** `answer`: what the server does with a refund; it may change `pays`, which the next read gives. */
async function start(page: Page, pays: Pay[], answer: (body: { secondFactor?: unknown; reason?: string }) => [number, unknown]) {
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: [...new Set([...ADMIN.permissions, "finance.read", "finance.edit", "riders.edit", "approval.decide", "settings.read"])] }, trips: [], riders: [{ ...RIDERS[0] }] } as never);
  await fakeSettings(page);
  const sent: unknown[] = [];
  const seen = { reads: 0 };
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (path.endsWith("/fee-payments")) { seen.reads += 1; return json(route, 200, { items: pays }); }
    if (path.endsWith("/payments/second-approval")) return json(route, 200, { on: true, maxMinor: { SEK: 15000 }, defaults: { on: true, maxMinor: { SEK: 200000 } } });
    if (path.endsWith("/auth/totp")) return json(route, 200, { enrolled: true, enrolledAt: "2026-12-01T09:00:00Z", recoveryCodesLeft: 10, required: false });
    if (path.endsWith("/stripe-refund")) { const body = request.postDataJSON() as { secondFactor?: unknown }; sent.push(body); return json(route, ...answer(body)); }
    return route.fallback();
  });
  await signIn(page, "Dashboard");
  await page.goto("/riders/R501?tab=wallet");
  const list = page.getByTestId("live-stripe-fee-payments");
  const row = (at: number) => list.getByTestId("stripe-fee-payment").nth(at);
  const reason = list.getByLabel("Reason", { exact: true });
  await reason.fill("Wrong fee");
  return { sent, seen, list, row, reason, refund: (at: number) => row(at).getByRole("button", { name: "Refund" }) };
}
const own = async (page: Page) => {
  await page.getByLabel("Your two-step code (only admin)").first().fill("123456");
  await page.getByRole("button", { name: "Approve it myself" }).first().click();
};
const ASKS: [number, unknown] = [403, error("second_factor_required", "forbidden")];
const SENT = "Refund sent. The money goes back to the card.";

test("own code, more than one payment: the list is read again, the reason is empty, nothing more goes without a new reason", async ({ page }) => {
  const pays = [{ ...TWICE }, { ...ONE }];
  const { sent, seen, list, row, reason, refund } = await start(page, pays, (body) => { if (!body.secondFactor) return ASKS; pays[0]!.status = "refund_pending"; return [200, pays[0]]; });
  await refund(0).click();
  await expect(page.getByLabel("Your two-step code (only admin)").first()).toBeVisible();
  const before = seen.reads;
  await own(page);
  await expect(row(0)).toContainText("Refund pending");
  expect(seen.reads).toBeGreaterThan(before);
  await expect(refund(0)).toHaveCount(0);
  await expect(reason).toHaveValue("");
  await expect(refund(1)).toBeDisabled();
  await refund(1).click({ force: true });
  await page.waitForTimeout(300);
  expect(sent).toHaveLength(2);
  await expect(list.getByText(SENT)).toHaveCount(1);
});

test("own code, one payment: the row says the refund is pending and the answer stays to be read", async ({ page }) => {
  const pays = [{ ...ONE }];
  const { sent, list, row, refund } = await start(page, pays, (body) => { if (!body.secondFactor) return ASKS; pays[0]!.status = "refund_pending"; return [200, pays[0]]; });
  await refund(0).click();
  await own(page);
  await expect(row(0)).toContainText("Refund pending");
  await expect(refund(0)).toHaveCount(0);
  await expect(list.getByText(SENT)).toHaveCount(1);
  expect(sent).toHaveLength(2);
});

test("own code, it waits for a second admin: said once, the reason is empty", async ({ page }) => {
  const { list, reason, refund } = await start(page, [{ ...ONE }], (body) => (body.secondFactor ? [202, { status: "pending_approval", approvalId: "AP1" }] : ASKS));
  await refund(0).click();
  await own(page);
  await expect(list.getByText("Over the limit: waiting for a second admin.")).toHaveCount(1);
  await expect(reason).toHaveValue("");
  await expect(refund(0)).toBeDisabled();
});

for (const withCode of [false, true]) test(`a refund refused with a conflict${withCode ? ", own code" : ""}: the list is read once more before the sentence says so`, async ({ page }) => {
  const pays = [{ ...ONE }];
  const { seen, list, row, refund } = await start(page, pays, (body) => { if (withCode && !body.secondFactor) return ASKS; pays[0]!.status = "refunded"; return [409, error(undefined, "version_mismatch")]; });
  let before = seen.reads;
  await refund(0).click();
  if (withCode) { await expect(page.getByLabel("Your two-step code (only admin)")).toBeVisible(); before = seen.reads; await own(page); }
  await expect(list.getByText("Someone else changed this record. It was reloaded; check it and try again.")).toHaveCount(1);
  expect(seen.reads).toBe(before + 1);
  await expect(row(0)).toContainText("Refunded");
  await expect(refund(0)).toHaveCount(0);
});

test("a wrong code: said once at the row, the payment, its button and the reason stay", async ({ page }) => {
  const { list, reason, refund } = await start(page, [{ ...ONE }], (body) => (body.secondFactor ? [403, error("invalid_totp_code", "forbidden")] : ASKS));
  await refund(0).click();
  await own(page);
  await expect(list.getByTestId("self-approve").getByRole("status")).toBeVisible();
  const said = (await list.getByTestId("self-approve").getByRole("status").innerText()).trim();
  await expect(list.getByText(said, { exact: true })).toHaveCount(1);
  await expect(reason).toHaveValue("Wrong fee");
  await expect(refund(0)).toBeEnabled();
});
