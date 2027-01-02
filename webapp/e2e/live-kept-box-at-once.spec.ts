import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, COMPLETED_TRIP, PAYOUTS, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * ORDER 28c: the box "A payment got no answer" stands in the tab that pressed as soon as the answer is lost, also when the
 * row leaves its list; and "An earlier request got no answer. Choose what to do with it ..." goes when that request ends.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...ADMIN.permissions, "settings.read", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "approval.decide"];
const TRIP = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };
const STOPPED = "An earlier request got no answer. Choose what to do with it in the box at the top first.";
const PAYOUT = { ...PAYOUTS[0]!, amount: SEK(41600), lines: [{ code: "trips", amount: SEK(41600), count: 1 }] };
const FAILED = { failureId: "refund:T2008:1", tripId: "T2008", riderId: "R1", riderName: "Sara", amount: SEK(3000), createdAt: "2026-12-22T20:05:00Z", canLetChoose: true };
const WAITING = { approvalId: "apr_1", action: "trip.refund", targetType: "refund", targetId: "T2001", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-17T09:00:00Z", amount: SEK(250000) };
type Call = { path: string; key: string };
type Server = { calls: Call[]; gone: boolean };

/** The first money press goes through on the server, which then takes its row off the list, and its answer is lost. */
async function open(page: Page, server: Server, outcome: Record<string, unknown> = { outcome: "never_ran" }) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: { role: "super", permissions: PERMS }, trips: [structuredClone(TRIP)] as never, riders: [{ ...RIDERS[0] }], payouts: [PAYOUT] as never });
  await fakeSettings(page);
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname.replace("/api/v1/admin", "");
    if (path === "/request-keys/settle") return json(route, 200, outcome);
    if (request.method() === "POST" && /\/(given-back|paid|approve|refund)$/.test(path)) {
      server.calls.push({ path, key: (await request.headerValue("idempotency-key")) ?? "" });
      server.gone = true;
      return route.abort("connectionreset");
    }
    if (path === "/refunds/card-failed") return json(route, 200, { items: server.gone ? [] : [FAILED] });
    if (path === "/payments/card") return json(route, 200, { debts: [], disputes: [], heldShares: [], transfers: [], accounts: [], alerts: [] });
    if (path === "/refunds/payouts" && server.gone) return json(route, 200, { items: [], nextCursor: null });
    if (path === "/payouts" && server.gone) return json(route, 200, { items: [], nextCursor: null });
    if (path === "/approvals") return json(route, 200, { items: server.gone || new URL(request.url()).searchParams.get("status") !== "pending_approval" ? [] : [WAITING] });
    return route.fallback();
  });
  await signIn(page, "Dashboard");
}
const box = (page: Page) => page.getByTestId("held-money");
const fresh = (): Server => ({ calls: [], gone: false });
/** To another page and back in the same tab: the list is read again. */
async function awayAndBack(page: Page, path: string) {
  for (const to of ["/trips", path]) await page.evaluate((next) => { window.history.pushState({}, "", next); window.dispatchEvent(new PopStateEvent("popstate")); }, to);
}
async function shown(page: Page, what: string) {
  await expect(box(page).getByTestId("held-money-what")).toHaveText(what);
  await expect(box(page).getByRole("button")).toHaveText(["Send the earlier one again", "Drop it"]);
}

test("card refund given back by hand: the box stands there after the lost answer, also when the row has left", async ({ page }) => {
  const server = fresh();
  await open(page, server);
  await page.goto("/payments");
  await page.getByRole("tab", { name: "Failed and retries" }).click();
  await page.getByTestId("card-refund-failed").getByRole("button", { name: "It is given back" }).click();
  const dialog = page.getByTestId("card-given-back");
  await dialog.getByLabel("Note (required)").fill("Paid back by Swish");
  await dialog.getByRole("button", { name: "It is given back" }).click();
  await shown(page, "Card refund given back by hand · Card refund refund:T2008:1");
  await awayAndBack(page, "/payments");
  await shown(page, "Card refund given back by hand · Card refund refund:T2008:1");
  await expect(page.getByTestId("card-refund-failed")).toHaveCount(0);
  expect(server.calls).toHaveLength(1);
});

test("payout marked as paid: the box stands there after the lost answer, also when the row has left", async ({ page }) => {
  const server = fresh();
  await open(page, server);
  await page.goto("/payouts");
  await page.getByTestId("live-payout-detail").getByRole("button", { name: "Mark as paid" }).click();
  await shown(page, `Payout marked as paid · Payout ${PAYOUT.payoutId}`);
  await awayAndBack(page, "/payouts");
  await expect(page.getByTestId("live-payouts")).toBeVisible();
  await expect(page.getByTestId("live-payout-detail")).toHaveCount(0);
  await shown(page, `Payout marked as paid · Payout ${PAYOUT.payoutId}`);
  expect(server.calls).toHaveLength(1);
});

test("refund to send by hand: the box stands there after the lost answer, also when the row has left", async ({ page }) => {
  const server = fresh();
  await open(page, server);
  await page.goto("/payouts");
  const list = page.getByTestId("live-refunds-to-send");
  await list.getByRole("button", { name: "Mark as paid" }).first().click();
  await expect(box(page).getByTestId("held-money-what")).toContainText("Refund marked as paid · Refund ");
  await awayAndBack(page, "/payouts");
  await expect(list).toContainText("No refund waits to be sent.");
  await expect(box(page).getByTestId("held-money-what")).toContainText("Refund marked as paid · Refund ");
  expect(server.calls).toHaveLength(1);
});

test("an approval: the row leaves at once, the box stands there", async ({ page }) => {
  const server = fresh();
  await open(page, server);
  await page.goto("/payments?tab=rules");
  await page.getByTestId("approval-row").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("approval-row")).toHaveCount(0);
  await shown(page, "Approve · Approval apr_1");
  expect(server.calls).toHaveLength(1);
});

/** The answer is lost: the browser keeps the request. */
const lost = (page: Page) => expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((name) => name.includes("kept-money") && localStorage.getItem(name)!.includes('"lost":true')))).toBe(true);
async function refund(page: Page, amount: string) {
  const money = page.getByTestId("live-trip-money");
  await money.getByLabel("Refund amount").fill(amount);
  await money.getByLabel("Why", { exact: true }).fill("Wrong route");
  await money.getByLabel("Goodwill").check();
  await money.getByRole("button", { name: "Give money back" }).click();
}
/** 10 kr without an answer, then 5 kr that is not sent: the form says to choose in the box. */
async function stop(page: Page) {
  await page.goto("/trips/T2008");
  await refund(page, "10");
  await lost(page);
  await refund(page, "5");
  await expect(page.getByTestId("live-trip-money").getByText(STOPPED)).toBeVisible();
}

test("the sentence 'choose in the box' goes when the request went through, and when it is dropped", async ({ page }) => {
  for (const outcome of [{ outcome: "ran", status: 201, answer: { refundId: "RF1", tripId: "T2008", amount: SEK(1000), status: "done" } }, { outcome: "never_ran" }]) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await open(page, fresh(), outcome);
    await stop(page);
    await box(page).getByRole("button", { name: "Drop it" }).click();
    await expect(box(page).getByTestId("held-money-item")).toHaveCount(0);
    await expect(page.getByText(STOPPED)).toHaveCount(0);
    await page.evaluate(() => sessionStorage.clear());
    await page.goto("/");
  }
});

test("the sentence goes when the other tab ends the request", async ({ page, context }) => {
  const other = await context.newPage();
  await open(page, fresh());
  await open(other, fresh());
  await stop(page);
  await box(other).getByRole("button", { name: "Drop it" }).click();
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByText(STOPPED)).toHaveCount(0);
});

test("a payout's own line and a command button's line lose the sentence too", async ({ page }) => {
  const server = fresh();
  await open(page, server);
  // A payout kept from before a reload: its button sends nothing and says why, until the request is dropped.
  await page.goto("/payouts");
  const detail = page.getByTestId("live-payout-detail");
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await lost(page);
  server.gone = false;
  await page.reload();
  await detail.getByRole("button", { name: "Mark as paid" }).click();
  await expect(page.getByTestId("payout-paid-error")).toHaveText(STOPPED);
  await box(page).getByRole("button", { name: "Drop it" }).click();
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByTestId("payout-paid-error")).toHaveCount(0);

  await page.route(`${API}/api/v1/admin/riders/*/wallet-credit`, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : route.abort("connectionreset")));
  await page.goto("/riders/R501?tab=wallet");
  const credit = page.getByTestId("live-wallet-credit");
  for (const sum of ["100", "200"]) {
    await credit.getByLabel("Wallet amount").fill(sum);
    await credit.getByRole("button", { name: "Add money to wallet" }).click();
    const modal = page.locator(".modal.open").last();
    const reason = modal.getByLabel(/^Reason$/);
    if ((await reason.evaluate((el) => el.tagName)) === "SELECT") await reason.selectOption({ index: 1 });
    else await reason.fill("Driver was late");
    await modal.getByRole("button", { name: "Confirm" }).click();
    await expect(credit.getByRole("button", { name: "Add money to wallet" })).toBeEnabled();
  }
  await expect(credit.getByText(STOPPED)).toBeVisible();
  await box(page).getByRole("button", { name: "Drop it" }).click();
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByText(STOPPED)).toHaveCount(0);
});

test("an approval's line under the list loses the sentence too", async ({ page }) => {
  const server = fresh();
  await open(page, server);
  await page.goto("/payments?tab=rules");
  const row = page.getByTestId("approval-row");
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(row).toHaveCount(0);
  server.gone = false; // not decided after all: the row is there again
  await page.reload();
  await row.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByTestId("approvals-queue").getByText(STOPPED)).toBeVisible();
  await box(page).getByRole("button", { name: "Drop it" }).click();
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByText(STOPPED)).toHaveCount(0);
});

test("a kept entry changed by hand never stops the panel: it is passed over, the good one stays", async ({ page }) => {
  await open(page, fresh());
  await page.goto("/trips/T2008");
  await refund(page, "10");
  await lost(page);
  await page.evaluate(() => {
    const name = Object.keys(localStorage).find((item) => item.includes("kept-money"))!;
    const entry = JSON.parse(localStorage.getItem(name)!);
    const at = (key: string) => name.slice(0, name.lastIndexOf(":") + 1) + key;
    localStorage.setItem(at("changed-path-key"), JSON.stringify({ ...entry, key: "changed-path-key", path: "/admin/trips/%E0%A4%A/refund" }));
    localStorage.setItem(at("another-name"), JSON.stringify(entry));
  });
  await page.reload();
  await expect(box(page).getByTestId("held-money-item")).toHaveCount(1);
  await expect(box(page).getByTestId("held-money-what")).toHaveText("Refund · Ride T2008");
  await box(page).getByRole("button", { name: "Drop it" }).click();
  await expect(box(page)).toHaveCount(0);
});

/** ORDER 28d. The refunds sent to the server; the first is answered "busy, nothing ran" when `answer` is called, a later one goes through. */
async function busyFirst(page: Page) {
  await open(page, fresh());
  const sent: { key: string; amount: number }[] = [];
  let answer = () => undefined as void;
  const gate = new Promise<void>((done) => { answer = done; });
  await page.route(`${API}/api/v1/admin/trips/T2008/refund`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    sent.push({ key: (await request.headerValue("idempotency-key")) ?? "", amount: (request.postDataJSON() as { amount: { amountMinor: number } }).amount.amountMinor });
    if (sent.length > 1) return json(route, 201, { refundId: "RF1", tripId: "T2008", amount: SEK(sent[sent.length - 1]!.amount), status: "done" });
    await gate;
    return json(route, 503, { code: "unavailable", reason: "server_busy", message: "The server is busy. Try again in a moment.", requestId: "r-503", retryable: true });
  });
  return { sent, answer: () => answer() };
}
/** The stopped press says why, the box offers the request, and "Send the earlier one again" ends both. */
async function saidAndSentAgain(page: Page, sent: { key: string; amount: number }[]) {
  const money = page.getByTestId("live-trip-money");
  await expect(money.getByText(STOPPED)).toBeVisible();
  expect(sent).toHaveLength(1);
  await shown(page, "Refund · Ride T2008");
  await box(page).getByRole("button", { name: "Send the earlier one again" }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual(sent[0]);
  await expect(page.getByText(STOPPED)).toHaveCount(0);
}

test("server busy, and the same form pressed again after more than 15 minutes: it is not sent, and the form says why", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-22T20:00:00Z"));
  const { sent, answer } = await busyFirst(page);
  // The sign-in lasts 15 minutes and is renewed, as on the real server.
  await page.route(`${API}/api/v1/**/auth/refresh`, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: CORS }) : json(route, 200, { accessToken: "access-1", refreshToken: "refresh-1", expiresIn: 900, actor: "admin", admin: { ...ADMIN, role: "super", permissions: PERMS } })));
  await page.goto("/trips/T2008");
  await refund(page, "100");
  await expect.poll(() => sent.length).toBe(1);
  answer();
  const button = page.getByTestId("live-trip-money").getByRole("button", { name: "Give money back" });
  await expect(button).toBeEnabled();
  // The admin works on, so the page does not sign them out.
  for (const minute of ["04", "08", "12", "16"]) {
    await page.clock.setFixedTime(new Date(`2026-12-22T20:${minute}:00Z`));
    await page.getByTestId("live-trip-money").getByLabel("Why", { exact: true }).press("End");
  }
  await button.click();
  await saidAndSentAgain(page, sent);
});

test("another amount stopped while the first is on its way, the first gets server busy: the first pressed again is not sent, and the form says why", async ({ page }) => {
  const { sent, answer } = await busyFirst(page);
  await page.goto("/trips/T2008");
  await refund(page, "100");
  await expect.poll(() => sent.length).toBe(1);
  await awayAndBack(page, "/trips");
  await expect(page.getByTestId("live-trip-money")).toHaveCount(0);
  await awayAndBack(page, "/trips/T2008");
  await refund(page, "10");
  await expect(page.getByTestId("live-trip-money").getByText(STOPPED)).toBeVisible();
  answer();
  // Nothing ran: the other amount would go now, so its sentence ends.
  await expect(page.getByTestId("live-trip-money").getByText(STOPPED)).toHaveCount(0);
  await refund(page, "100");
  await saidAndSentAgain(page, sent);
});
