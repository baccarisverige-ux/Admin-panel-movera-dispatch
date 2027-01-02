import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, PAYOUTS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * The weekly run on "Approve it myself" (contract 0.18.352, contract.json#adminApproval.partB + #payoutMode.approveGuard)
 * says what the server answered, in the words the "Approve run" button beside it already has: approved, changed meanwhile
 * (409 run_changed with the fresh card), waiting for a second admin (202), or busy (503).
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "finance.read", "finance.edit", "settings.read"];
const WAITING = { ...PAYOUTS[0]!, payoutId: "PY9", status: "pending_approval", amount: SEK(1_000_000) };
const CHANGED = "The run changed while you looked. Payouts now: 2. To pay now: 15\u00a0000,00\u00a0kr. It was reloaded; check it and approve again.";
type Body = { expectedCount: number; expectedTotal: unknown; secondFactor?: unknown; reason: string };
type Answer = [status: number, body: unknown];

/** The only admin: without a code the server asks for it, with the code it gives the next of `answers`. */
async function open(page: Page, answers: (Answer | Promise<Answer>)[]) {
  const state = await fakeTripServer(page, { admin: { permissions: PERMS }, payouts: [WAITING] });
  await fakeSettings(page);
  const sent: { body: Body; key: string | undefined }[] = [];
  await page.route(`${API}/api/v1/admin/payments/second-approval`, (route) => json(route, 200, { on: true, maxMinor: { SEK: 200000 }, defaults: { on: true, maxMinor: { SEK: 200000 } } }));
  await page.route(`${API}/api/v1/admin/auth/totp`, (route) => json(route, 200, { enrolled: true, enrolledAt: "2026-12-16T09:00:00Z", recoveryCodesLeft: 10, required: false }));
  await page.route(`${API}/api/v1/admin/payouts/runs/approve`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = request.postDataJSON() as Body;
    if (!body.secondFactor) return json(route, 403, { code: "forbidden", reason: "second_factor_required", message: "This amount is over the limit.", requestId: "r-403", retryable: false });
    sent.push({ body, key: request.headers()["idempotency-key"] });
    const [status, answer] = (await answers[Math.min(sent.length, answers.length) - 1])!;
    if (status === 0) return route.abort();
    if (status === 200) state.payouts[0] = { ...state.payouts[0]!, status: "pending" };
    return json(route, status, answer);
  });
  await signIn(page, "Dashboard");
  await page.goto("/payouts");
  const runs = page.getByTestId("live-payout-runs");
  await runs.getByRole("button", { name: "Approve run" }).click();
  const modal = page.locator(".modal.open").last();
  const reason = modal.getByLabel(/^Reason$/);
  if ((await reason.evaluate((el) => el.tagName)) === "SELECT") await reason.selectOption({ index: 1 });
  else await reason.fill("Checked the run");
  await modal.getByRole("button", { name: "Confirm" }).click();
  const self = runs.getByTestId("self-approve");
  await expect(self.getByLabel("Your two-step code (only admin)")).toBeVisible();
  const close = modal.getByRole("button", { name: /^(Cancel|Close)$/ }).first();
  if (await close.count()) await close.click();
  const approve = async (code: string) => {
    if ((await self.getByLabel("Reason").inputValue()) === "") await self.getByLabel("Reason").fill("Checked the run");
    await self.getByLabel("Your two-step code (only admin)").fill(code);
    await self.getByRole("button", { name: "Approve it myself" }).click();
  };
  return { runs, self, sent, approve, state };
}
const fresh = { country: "SE", periodEnd: WAITING.periodEnd, count: 2, total: [SEK(1_500_000)] };
const runChanged: Answer = [409, { code: "conflict", reason: "run_changed", message: "The run changed since you looked at it. Check the new numbers and approve again.", requestId: "r-409", retryable: false, projection: fresh }];
const approved: Answer = [200, { country: "SE", periodEnd: WAITING.periodEnd, approved: 2, total: fresh.total }];

test("changed meanwhile: the same words and the fresh line as Approve run, never approved; the next press sends the fresh numbers", async ({ page }) => {
  const { runs, self, sent, approve, state } = await open(page, [runChanged, approved]);
  await approve("123456");
  await expect(self.getByRole("status")).toHaveText(CHANGED);
  await expect(runs.getByTestId("live-payout-run-fresh")).toHaveText("Server now: 2 payouts \u00b7 15\u00a0000,00\u00a0kr");
  await expect(page.getByText("Run approved: the payouts can be paid.")).toHaveCount(0);
  expect(state.payouts[0]!.status).toBe("pending_approval");
  expect(sent[0]!.body).toMatchObject({ expectedCount: 1, expectedTotal: [SEK(1_000_000)] });
  await approve("654321");
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]!.body).toMatchObject({ expectedCount: 2, expectedTotal: fresh.total, secondFactor: { totpCode: "654321" } });
  await expect(page.getByTestId("live-payout-runs")).toHaveCount(0);
});

test("waiting for a second admin (202): says so, never approved", async ({ page }) => {
  const { self, approve } = await open(page, [[202, { status: "pending_approval", approvalId: "apr_9" }]]);
  await approve("123456");
  await expect(self.getByRole("status")).toHaveText("Over the limit: waiting for a second admin.");
  await expect(page.getByText("Run approved: the payouts can be paid.")).toHaveCount(0);
});

test("changed, then waiting for a second admin: the line with the numbers from before is gone", async ({ page }) => {
  const { runs, self, approve } = await open(page, [runChanged, [202, { status: "pending_approval", approvalId: "apr_9" }]]);
  await approve("123456");
  await expect(runs.getByTestId("live-payout-run-fresh")).toBeVisible();
  await approve("654321");
  await expect(self.getByRole("status")).toHaveText("Over the limit: waiting for a second admin.");
  await expect(runs.getByTestId("live-payout-run-fresh")).toHaveCount(0);
});

test("busy (503): the words for a busy server, never approved; the next press sends the same request again", async ({ page }) => {
  const { self, sent, approve } = await open(page, [[503, { code: "unavailable", reason: "server_busy", message: "The server is busy. Try again in a moment.", requestId: "r-503", retryable: true, retryAfterSeconds: 2 }], approved]);
  await approve("123456");
  await expect(self.getByRole("status")).toHaveText("The server could not do this right now. Try again in a moment.");
  await approve("123456");
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]!.key).toBe(sent[0]!.key);
  await expect(page.getByTestId("live-payout-runs")).toHaveCount(0);
});

const busy: Answer = [503, { code: "unavailable", reason: "server_busy", message: "The server is busy. Try again in a moment.", requestId: "r-503", retryable: true, retryAfterSeconds: 2 }];
const tooMany: Answer = [429, { code: "rate_limited", message: "Too many attempts.", requestId: "r-429", retryable: true }];
for (const [name, refusal] of [["busy (503)", busy], ["too many attempts (429)", tooMany]] as const) test(`${name}, then a new code: the code typed now is sent, as the same request`, async ({ page }) => {
  const { sent, approve } = await open(page, [refusal, approved]);
  await approve("123456");
  await expect.poll(() => sent.length).toBe(1);
  await approve("654321");
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]!.body).toEqual({ ...sent[0]!.body, secondFactor: { totpCode: "654321" } });
  expect(sent[1]!.key).toBe(sent[0]!.key);
  await expect(page.getByTestId("live-payout-runs")).toHaveCount(0);
});

test("no answer at all, then a new code: the first request goes again as it was, because it may have gone through", async ({ page }) => {
  const { sent, approve } = await open(page, [[0, null], busy, approved]);
  for (const [at, code] of [[1, "123456"], [2, "654321"], [3, "111222"]] as const) {
    await approve(code);
    await expect.poll(() => sent.length).toBe(at);
  }
  for (const again of sent.slice(1)) expect(again).toEqual(sent[0]);
});

for (const [name, late] of [["approved late", approved], ["lost", [0, null] as Answer]] as const) test(`leave the page and come back while the first request is on its way (${name}): a new code sends the first request again as it was`, async ({ page }) => {
  let answerNow!: (answer: Answer) => void;
  const onItsWay = new Promise<Answer>((resolve) => { answerNow = resolve; });
  const { sent, approve } = await open(page, [onItsWay, [202, { status: "pending_approval", approvalId: "apr_9" }]]);
  await approve("123456");
  await expect.poll(() => sent.length).toBe(1);
  // By the menu, not by a reload: a reload of the tab ends every kept request.
  const menu = page.getByRole("navigation").first();
  await menu.getByRole("link", { name: "Payments", exact: true }).click();
  await expect(page.getByTestId("live-payout-runs")).toHaveCount(0);
  await menu.getByRole("link", { name: "Payouts", exact: true }).click();
  await approve("654321");
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual(sent[0]);
  answerNow(late);
});
