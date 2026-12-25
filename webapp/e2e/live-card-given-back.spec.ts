import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * Leading 09:41 + 09:49, row L-REFUND-GIVEN-BY-HAND (contract 0.18.254 cardPayments.cardRefundFailedAdmin.givenBack;
 * server #487 = F's eb4f1dfd, src/admin/tripRoutes.ts:242 and payments/cardRefundOutcome.ts givenBackCheck/setGivenBack):
 * in Card refunds that failed, "It is given back" with a note that must be written, POST
 * /admin/refunds/card-failed/{failureId}/given-back { note, approvalAware }. The dialog says it is only for the WHOLE refund
 * (there is no part amount). The server's real answers: 200 { failureId, tripId, amount, givenBackAt }; 202 pending
 * approval; 409 conflict card_refund_sent; 409 invalid_transition card_refund_failure_settled (also on a repeat with the
 * same key after the first went through); 404 not_found card_refund_failure_not_found; 503 unavailable payments_unavailable.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "payments.refund", "finance.read", "finance.edit"];
const ROW = { failureId: "refund:T2008:1", tripId: "T2008", riderId: "R1", riderName: "Sara", amount: SEK(3000), createdAt: "2026-12-22T20:05:00Z", canLetChoose: true };
const refusal = (status: number, code: string, reason: string, message: string) => ({ status, body: { code, message, requestId: `r-${status}`, retryable: status === 503, reason } });
const ANSWERS = {
  ok: { status: 200, body: { failureId: ROW.failureId, tripId: "T2008", amount: SEK(3000), givenBackAt: "2026-12-23T10:00:00Z" } },
  pending: { status: 202, body: { approvalId: "AP1", status: "pending_approval", action: "refund.given_back" } },
  sent: refusal(409, "conflict", "card_refund_sent", "The card got this refund after all, or it is still open."),
  settled: refusal(409, "invalid_transition", "card_refund_failure_settled", "This failed card refund is already settled."),
  gone: refusal(404, "not_found", "card_refund_failure_not_found", "No such failed card refund."),
  down: refusal(503, "unavailable", "payments_unavailable", "Stripe did not answer."),
} as const;
type Answer = keyof typeof ANSWERS | "abort";

async function open(page: Page, answers: Answer[], language?: string, permissions: string[] = PERMS) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { role: "super", permissions, ...(language ? { language } : {}) }, trips: [{ ...structuredClone(COMPLETED_TRIP), tripId: "T2008" }] as never, riders: [{ ...RIDERS[0] }] });
  await fakeSettings(page);
  const posts: { path: string; body: unknown; key: string | null }[] = [];
  const lists = { count: 0, rows: [ROW] as unknown[] };
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    if (url.pathname === "/api/v1/admin/refunds/card-failed") { lists.count += 1; return json(route, 200, { items: lists.rows }); }
    if (url.pathname.endsWith("/given-back") && req.method() === "POST") {
      posts.push({ path: url.pathname, body: req.postDataJSON(), key: await req.headerValue("idempotency-key") });
      const next = answers.shift() ?? "settled";
      if (next === "abort") { lists.rows = []; return route.abort("connectionreset"); }
      if (next === "ok") lists.rows = [];
      return json(route, ANSWERS[next].status, ANSWERS[next].body);
    }
    if (url.pathname === "/api/v1/admin/payments/card") return json(route, 200, { debts: [], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: [] });
    return route.fallback();
  });
  return { posts, lists };
}
async function toRow(page: Page, landing = "Dashboard", tab = "Failed and retries") {
  await signIn(page, landing);
  await page.goto("/payments");
  await page.getByRole("tab", { name: tab }).click();
  return page.getByTestId("card-refund-failed").first();
}
const WHOLE = "Only for the whole refund of 30,00 kr: the money already reached the rider outside Movera. There is no part amount.";

test("It is given back: the dialog says WHOLE refund, the note must be written, it sends { note, approvalAware } and the row leaves", async ({ page }) => {
  const { posts } = await open(page, ["ok"]);
  const row = await toRow(page);
  await row.getByRole("button", { name: "It is given back" }).click();
  const dialog = page.getByTestId("card-given-back");
  await expect(dialog).toContainText(WHOLE);
  const confirm = dialog.getByRole("button", { name: "It is given back" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Note (required)").fill("   ");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Note (required)").fill("Paid back by Swish on 22 Dec");
  await confirm.click();
  await expect(page.getByTestId("card-refunds-failed").getByRole("status")).toHaveText("Marked as given back.");
  await expect(page.getByTestId("card-refund-failed")).toHaveCount(0);
  expect(posts.map(({ path, body }) => ({ path, body }))).toEqual([{ path: "/api/v1/admin/refunds/card-failed/refund%3AT2008%3A1/given-back", body: { note: "Paid back by Swish on 22 Dec", approvalAware: true } }]);
});

test("0.18.293: the refund of a cancel or no-show fee stays in the list without the button, the ride's refund keeps it", async ({ page }) => {
  const { lists } = await open(page, []);
  lists.rows = [{ ...ROW, failureId: "fee_refund:re_1", canLetChoose: false }, ROW];
  await toRow(page);
  const rows = page.getByTestId("card-refund-failed");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByRole("button", { name: "It is given back" })).toHaveCount(0);
  await expect(rows.nth(0)).toContainText("No refund to change: check it in Stripe");
  await expect(rows.nth(1).getByRole("button", { name: "It is given back" })).toBeVisible();
});

test("over the limit: 202 says it waits for a second admin", async ({ page }) => {
  await open(page, ["pending"]);
  const row = await toRow(page);
  await row.getByRole("button", { name: "It is given back" }).click();
  await page.getByTestId("card-given-back").getByLabel("Note (required)").fill("Bank transfer 22 Dec");
  await page.getByTestId("card-given-back").getByRole("button", { name: "It is given back" }).click();
  await expect(page.getByTestId("card-refunds-failed").getByRole("status")).toHaveText("Over the limit: waiting for a second admin.");
});

for (const [answer, words] of [
  ["sent", "The card has this refund or is still getting it. Do not pay it now. Check again later."],
  ["settled", "This refund is already settled."],
  ["gone", "This refund was not found."],
  ["down", "The server could not do this right now. Try again in a moment."],
] as const) {
  test(`the server's ${answer} answer reads in our words, never the server's English`, async ({ page }) => {
    await open(page, [answer]);
    const row = await toRow(page);
    await row.getByRole("button", { name: "It is given back" }).click();
    await page.getByTestId("card-given-back").getByLabel("Note (required)").fill("Paid back by Swish");
    await page.getByTestId("card-given-back").getByRole("button", { name: "It is given back" }).click();
    const box = page.getByTestId("card-refunds-failed");
    await expect(box).toContainText(words);
    await expect(box).not.toContainText(ANSWERS[answer].body.message);
  });
}

test("a repeat with the same key after the first went through (lost answer): 409 settled reads as already settled and the list is read again", async ({ page }) => {
  const { posts, lists } = await open(page, ["abort", "settled"]);
  const row = await toRow(page);
  await row.getByRole("button", { name: "It is given back" }).click();
  const dialog = page.getByTestId("card-given-back");
  await dialog.getByLabel("Note (required)").fill("Paid back by Swish");
  await dialog.getByRole("button", { name: "It is given back" }).click();
  await expect(dialog.getByLabel("Note (required)")).toHaveValue("Paid back by Swish");
  const before = lists.count;
  await dialog.getByRole("button", { name: "It is given back" }).click();
  await expect(page.getByTestId("card-refunds-failed")).toContainText("This refund is already settled.");
  await expect.poll(() => lists.count).toBeGreaterThan(before);
  await expect(page.getByTestId("card-refund-failed")).toHaveCount(0);
  expect(posts).toHaveLength(2);
  expect(posts[0]!.key).toBeTruthy();
  expect(posts[1]!.key).toBe(posts[0]!.key);
});

for (const [language, landing, tab, button] of [["sv", "Kontrollpanel", "Misslyckade och nya försök", "Den är återbetald"], ["fr", "Tableau de bord", "Échecs et nouvelles tentatives", "Il est remboursé"]] as const) {
  test(`${language}: the owner's button words`, async ({ page }) => {
    await open(page, [], language);
    const row = await toRow(page, landing, tab);
    await expect(row.getByRole("button", { name: button })).toBeVisible();
  });
}

test("without finance.edit there is no button", async ({ page }) => {
  await open(page, [], undefined, PERMS.filter((p) => p !== "finance.edit"));
  const row = await toRow(page);
  await expect(row).toContainText("Sara");
  await expect(row.getByRole("button", { name: "Let the rider choose" })).toBeVisible();
  await expect(row.getByRole("button", { name: "It is given back" })).toHaveCount(0);
});
