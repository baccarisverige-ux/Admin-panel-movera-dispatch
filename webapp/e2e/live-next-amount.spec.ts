import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { ACTIVE_TRIP, ADMIN, API, COMPLETED_TRIP, DRIVER, RIDERS, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * The money boxes keep what is typed (TEN OF TEN order 31b): an answer takes away only the text that was sent, a refusal
 * takes nothing away, and the page being read again changes nothing in the box. What counts is the body of the next send.
 */
const NOW = new Date("2026-12-15T10:00:00Z");
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const PERMS = [...new Set([...ADMIN.permissions, "settings.read", "settings.edit", "trips.intervene", "payments.refund", "finance.read", "finance.edit", "drivers.edit", "riders.edit", "dispatch.read", "dispatch.edit", "dispatch.control", "approval.decide"])];
const FINISHED = { ...COMPLETED_TRIP, tripId: "T2008", paymentMethod: "cash", fare: SEK(31800), moneySplit: { riderPaid: SEK(31800), driverTotal: SEK(6365), movera: SEK(1435), debtCollected: SEK(0), refunded: SEK(0) } };
const BOOKED = { ...ACTIVE_TRIP, tripId: "T3001", kind: "scheduled", status: "requested", version: 5, driver: undefined, driverId: undefined, scheduledAt: "2099-01-01T08:00:00Z", reservation: { mode: "list", dispatchAt: "2099-01-01T07:40:00Z", freeChangeUntil: "2099-01-01T07:00:00Z", noDriver: true } };
const SEARCHING = { ...ACTIVE_TRIP, tripId: "T2003", status: "searching", version: 2, driverId: undefined, driver: undefined, acceptedAt: undefined, riderId: "R501", createdAt: "2026-12-15T09:56:00Z" };
const CLAIM = { claimId: "cc_1", tripId: "T2001", state: "asked", amountAsked: SEK(80000), words: "Seat", photos: [], askedAt: "2026-12-14T10:00:00Z", maxAmount: SEK(200000), zoneId: "Z001", driverId: "D1001", driverFirstName: "Anna" };
const LIMIT = { on: true, maxMinor: { SEK: 200000, EUR: 18000 }, defaults: { on: true, maxMinor: { SEK: 200000, EUR: 18000 } } };
const near = (driverId: string, firstName: string) => ({ driverId, firstName, onlineStatus: "online", location: { lat: 59.333, lng: 18.064, measuredAt: NOW.toISOString() }, distanceMeters: 900, pickupEtaSeconds: 180, zoneId: "Z001", categoryIds: ["standard"] });

type Body = Record<string, any>;
type Form = {
  name: string;
  at: string;
  open?: (page: Page) => Promise<void>;
  box: (page: Page) => Locator;
  /** The other fields the form needs; only the empty ones are filled. */
  rest?: (page: Page) => Promise<void>;
  /** Sends it; gives back the words of the step that asks once more. */
  press: (page: Page) => Promise<string | void>;
  /** What that step says of the amount. */
  asks?: RegExp;
  /** What this form's server answers besides the shared fakes. */
  answer?: (path: string, method: string, body: Body, query: URLSearchParams) => unknown;
  /** The reading that follows the answer. */
  again: RegExp;
};
const fillEmpty = async (box: Locator, text: string) => { if ((await box.inputValue()) === "") await box.fill(text); };
const money = (page: Page) => page.getByTestId("live-trip-money");
const panel = (page: Page) => page.getByTestId("assign-panel");
const payout = (page: Page) => page.getByTestId("payout-adjust-form");
const claim = (page: Page) => page.getByTestId("cleaning-claim-decide");
const FREE = { driverId: "D1002", firstName: "Bo", lastName: "Ek", onlineStatus: "online", zoneId: "Z001", zoneIds: ["Z001"], categoryIds: ["standard"], location: { lat: 59.333, lng: 18.064, measuredAt: NOW.toISOString() }, tripId: null };
const onMap = (page: Page) => page.getByRole("dialog", { name: /^Rider / });
const openPanel = async (page: Page) => { await page.getByRole("button", { name: /^Nearby drivers for / }).first().click(); await expect(panel(page)).toBeVisible(); };
const onPanel = (path: string, method: string) =>
  path.endsWith("/trips/T2003") && method === "GET" ? SEARCHING
    : path.endsWith("/nearby-drivers") ? { scope: "zone", items: [near("D1001", "Anna"), near("D1002", "Bo")] }
      : path.endsWith("/T2003/offers") ? { items: [], nextCursor: null }
        : path.endsWith("/radar-group") ? { groupId: "rg_1", tripId: "T2003", offers: [{ groupId: "rg_1" }], expiresAt: "2026-12-15T10:00:20Z", projection: SEARCHING }
          : /\/(assign|driver-bonus)$/.test(path) ? SEARCHING : undefined;
const onPayout = (path: string, method: string, body: Body) =>
  path.endsWith("/payout-adjustments") ? (method === "GET" ? { items: [] } : { adjustmentId: "a1", type: body["type"], label: "x", amount: body["amount"], createdAt: NOW.toISOString(), payoutId: null })
    : path === "/admin/payouts" ? { items: [], nextCursor: null } : undefined;

const FORMS: Form[] = [
  {
    name: "refund", at: "/trips/T2008", box: (page) => money(page).getByLabel("Refund amount"), again: /\/trips\/T2008$/,
    rest: async (page) => { await fillEmpty(money(page).getByLabel("Why", { exact: true }), "Wrong route"); await money(page).getByLabel("Goodwill").check(); },
    press: (page) => money(page).getByRole("button", { name: "Give money back" }).click(),
  },
  {
    name: "driver pay change", at: "/trips/T2008", box: (page) => money(page).getByLabel("Driver pay change"), again: /\/trips\/T2008$/,
    rest: (page) => fillEmpty(money(page).getByLabel("Reason for the pay change"), "Long wait"),
    press: (page) => money(page).getByRole("button", { name: "Change pay" }).click(),
  },
  {
    name: "money to a rider's wallet", at: "/riders/R501?tab=wallet", box: (page) => page.getByLabel("Wallet amount"), again: /\/admin\/riders$/,
    answer: (path, method) => (path.endsWith("/wallet-credit") && method === "POST" ? { ...RIDERS[0], version: 9 } : undefined),
    press: async (page) => { await page.getByRole("button", { name: "Add money to wallet" }).click(); return confirm(page); },
  },
  {
    name: "money for the driver", at: "/trips/T2003", open: openPanel, box: (page) => panel(page).getByLabel("Money for the driver"), again: /\/T2003\/offers$/, answer: onPanel, asks: /75,00/,
    press: async (page) => { await panel(page).getByTestId("driver-bonus-box").getByRole("button", { name: "Add money" }).click(); return confirm(page); },
  },
  {
    name: "money with an exclusive offer", at: "/trips/T2003", open: openPanel, box: (page) => panel(page).getByLabel("Money for the driver"), again: /\/T2003\/offers$/, answer: onPanel, asks: /75,00/,
    press: async (page) => { await panel(page).getByRole("button", { name: "Assign Bo" }).click(); return confirm(page); },
  },
  {
    name: "money with a radar to ticked drivers", at: "/trips/T2003", open: openPanel, box: (page) => panel(page).getByLabel("Money for the driver"), again: /\/T2003\/offers$/, answer: onPanel,
    press: async (page) => {
      const tick = panel(page).getByRole("checkbox", { name: "Select Anna for the radar" });
      if (!(await tick.isChecked())) await tick.click();
      await panel(page).locator(".as-radar-bar").getByRole("button", { name: "Send to radar" }).click();
      return confirm(page);
    },
  },
  {
    name: "money with an offer from the map", at: "/?country=SE&tab=live&ride=T2003", again: /\/T2003\/offers$/, asks: /75,00/,
    answer: (path, method) => (path.endsWith("/live/drivers") ? { items: [FREE], updatedAt: NOW.toISOString() } : onPanel(path, method)),
    open: async (page) => {
      await page.getByRole("list", { name: "Riders looking for a driver" }).locator("li").first().getByRole("button", { name: /on the map$/ }).click();
      await onMap(page).getByRole("button", { name: "Nearby driver", exact: true }).click();
    },
    box: (page) => onMap(page).getByLabel("Money for the driver"),
    press: async (page) => { await onMap(page).getByRole("button", { name: /^Send exclusive offer/ }).click(); return confirm(page); },
  },
];

/** The step that asks once more, where there is one; gives back its words. */
async function confirm(page: Page): Promise<string> {
  const modal = page.locator(".modal.open").last();
  const button = modal.getByRole("button", { name: /^(Confirm|Save)$/ });
  if (!(await button.waitFor({ timeout: 1_500 }).then(() => true, () => false))) return "";
  const reason = modal.getByLabel("Reason", { exact: true });
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  const said = await modal.innerText();
  await button.click();
  return said;
}

type First = "answered" | "refused" | "asks for the code";
/** The page with the form open; the first send is held until `release`. */
async function start(page: Page, form: Pick<Form, "at" | "open" | "answer">, first: First = "answered", hold = 1) {
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const trips = form.at.endsWith("T2003") ? [SEARCHING] : [FINISHED, BOOKED];
  await fakeTripServer(page, { admin: { language: "en", role: "super", permissions: PERMS }, trips: structuredClone(trips), riders: [{ ...RIDERS[0] }], drivers: [{ ...DRIVER, accountStatus: "active", onlineStatus: "online" }] } as never);
  await fakeSettings(page);
  const sent: { path: string; body: Body }[] = [];
  const read: string[] = [];
  let release = () => undefined as void;
  const gate = new Promise<void>((done) => { release = done; });
  await page.route(`${API}/api/v1/admin/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const body = request.method() === "GET" ? {} : ((request.postDataJSON() ?? {}) as Body);
    if (request.method() === "GET") {
      read.push(path);
      if (path.endsWith("/payments/second-approval")) return json(route, 200, LIMIT);
      if (path.endsWith("/auth/totp")) return json(route, 200, { enrolled: true, enrolledAt: "2026-12-01T09:00:00Z", recoveryCodesLeft: 10, required: false });
    } else if (/\/(refund|driver-pay|wallet-credit|driver-bonus|assign|radar-group|payout-adjustments|approve)$/.test(path)) {
      sent.push({ path, body });
      const nth = sent.length;
      if (nth === hold) await gate;
      if (first === "refused" && nth === 1) return json(route, 422, { code: "validation_failed", message: "Refused", requestId: "r1", retryable: false });
      if (first === "asks for the code" && nth === 1) return json(route, 403, { code: "forbidden", reason: "second_factor_required", message: "Over the limit", requestId: "r1", retryable: false });
    }
    const own = form.answer?.(path, request.method(), body, url.searchParams);
    return own === undefined ? route.fallback() : json(route, 200, own);
  });
  await signIn(page, "Dashboard");
  await page.goto(form.at);
  await form.open?.(page);
  return { sent, read, release: () => release() };
}
const amountOf = (body: Body | undefined): unknown => (body?.["amount"] ?? body?.["change"] ?? body?.["driverBonus"] ?? { amountMinor: body?.["amountMinor"] })["amountMinor"];
/** Types key by key over what stands there. */
async function typeOver(box: Locator, text: string) {
  await box.click();
  await box.press("Control+a");
  await box.pressSequentially(text);
}
async function typeOn(box: Locator, text: string) {
  await box.press("End");
  await box.pressSequentially(text);
}

for (const form of FORMS) {
  // 7 then 75: the box holds the very text that was sent at the moment the answer comes.
  for (const firstAmount of ["50", "7"]) test(`${form.name}: 75 typed right after ${firstAmount} is shown and sent as 75`, async ({ page }) => {
    const { sent, read, release } = await start(page, form);
    const box = form.box(page);
    await box.fill(firstAmount);
    await form.rest?.(page);
    await form.press(page);
    await expect.poll(() => sent.length).toBe(1);
    await typeOver(box, "7");
    const before = read.length;
    release();
    await expect.poll(() => read.slice(before).some((path) => form.again.test(path)), { message: "the page is read again" }).toBe(true);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await page.waitForTimeout(400);
    await typeOn(box, "5");
    await expect(box).toHaveValue("75");
    await form.rest?.(page);
    const said = await form.press(page);
    if (form.asks) expect(said).toMatch(form.asks);
    await expect.poll(() => sent.length).toBe(2);
    expect(amountOf(sent[0]!.body)).toBe(Number(firstAmount) * 100);
    expect(amountOf(sent[1]!.body)).toBe(7500);
  });

  test(`${form.name}: a sent amount is taken away when nothing was typed since`, async ({ page }) => {
    const { sent, release } = await start(page, form);
    const box = form.box(page);
    await box.fill("50");
    await form.rest?.(page);
    await form.press(page);
    await expect.poll(() => sent.length).toBe(1);
    release();
    await expect(box).toHaveValue("");
  });

  test(`${form.name}: a refusal takes nothing away`, async ({ page }) => {
    const { sent, release } = await start(page, form, "refused");
    const box = form.box(page);
    await box.fill("50");
    await form.rest?.(page);
    await form.press(page);
    await expect.poll(() => sent.length).toBe(1);
    await typeOver(box, "7");
    release();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await page.waitForTimeout(400);
    await typeOn(box, "5");
    await expect(box).toHaveValue("75");
  });
}

test("money for the driver: where it applies, picked while the last one is sent, stays picked", async ({ page }) => {
  const form = FORMS.find((one) => one.name === "money for the driver")!;
  const { sent, release } = await start(page, form);
  const box = form.box(page);
  const radar = panel(page).getByTestId("driver-bonus-scope").getByRole("button", { name: "Radar" });
  await box.fill("50");
  await form.press(page);
  await expect.poll(() => sent.length).toBe(1);
  await radar.click();
  release();
  await expect(box).toHaveValue("");
  await expect(radar).toHaveAttribute("aria-pressed", "true");
});

test("driver payout, own approval with the code: 75 typed right after 50 is shown, asked and sent as 75", async ({ page }) => {
  const { sent, release } = await start(page, { at: "/drivers/D1001", answer: onPayout }, "asks for the code", 2);
  const box = payout(page).getByLabel("Amount"), why = payout(page).getByLabel("Reason");
  await box.fill("50");
  await why.fill("Weekend bonus");
  await payout(page).getByRole("button", { name: "Save" }).click();
  await confirm(page);
  await expect.poll(() => sent.length).toBe(1);
  await page.locator(".modal.open").getByRole("button", { name: "Cancel" }).click();
  const code = page.getByTestId("driver-payouts").getByTestId("self-approve");
  await code.getByLabel("Your two-step code (only admin)").fill("123456");
  await code.getByRole("button", { name: "Approve it myself" }).click();
  await expect.poll(() => sent.length).toBe(2);
  await typeOver(box, "7");
  release();
  await expect(code).toContainText("Saved.");
  await page.waitForTimeout(400);
  await typeOn(box, "5");
  await expect(box).toHaveValue("75");
  await expect(why).toHaveValue("");
  await why.fill("Second bonus");
  await payout(page).getByRole("button", { name: "Save" }).click();
  expect(await confirm(page)).toContain("75,00");
  await expect.poll(() => sent.length).toBe(3);
  expect(sent.map((one) => amountOf(one.body))).toEqual([5000, 5000, 7500]);
});

test("driver payout with Save: nothing can be typed in the box while it is sent", async ({ page }) => {
  const { sent, release } = await start(page, { at: "/drivers/D1001", answer: onPayout });
  const box = payout(page).getByLabel("Amount");
  await box.fill("50");
  await payout(page).getByLabel("Reason").fill("Weekend bonus");
  await payout(page).getByRole("button", { name: "Save" }).click();
  await confirm(page);
  await expect.poll(() => sent.length).toBe(1);
  expect(await box.click({ timeout: 1_000 }).then(() => "typed", () => "covered")).toBe("covered");
  release();
  await expect(page.locator(".modal.open")).toHaveCount(0);
  await expect(box).toHaveValue("");
});

test("cleaning claim: the form goes with the answer, a half typed amount cannot be sent", async ({ page }) => {
  // As the server does it: a decided claim has another state and leaves "Waiting for support".
  let state = "asked";
  const { sent, release } = await start(page, {
    at: "/cleaning-claims",
    answer: (path, method, _body, query) => {
      if (method === "POST" && path.endsWith("/approve")) { state = "approved"; return { ...CLAIM, state, amountApproved: SEK(5000) }; }
      if (path.endsWith("/cleaning-claims")) return { items: query.get("state") === state ? [{ ...CLAIM, state }] : [], nextCursor: null };
      return path.endsWith("/cleaning-claims/cc_1") ? { ...CLAIM, state } : undefined;
    },
  });
  await page.getByTestId("cleaning-claim-row").getByRole("button").first().click();
  const box = claim(page).getByLabel("Amount to approve");
  await box.fill("50");
  await claim(page).getByRole("button", { name: /^Approve/ }).click();
  await expect.poll(() => sent.length).toBe(1);
  await typeOver(box, "7");
  release();
  await expect(page.getByTestId("cleaning-claims-done")).toContainText("50,00");
  await expect(box).toHaveCount(0);
  await expect(page.getByTestId("cleaning-claim-row")).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test("raise of a booked ride: the form goes with the answer, a half typed amount cannot be sent", async ({ page }) => {
  const { sent, release } = await start(page, { at: "/reservations", answer: (path, method) => (path.endsWith("/driver-bonus") && method === "POST" ? { ...BOOKED, version: 6 } : undefined) });
  const row = page.getByTestId("resv-T3001");
  const raise = row.locator('[data-command="admin.reservation.raise"]');
  await raise.first().click();
  const box = row.getByLabel("Amount to add");
  await box.fill("50");
  await raise.last().click();
  await expect.poll(() => sent.length).toBe(1);
  await typeOver(box, "7");
  release();
  await expect(box).toHaveCount(0);
  await raise.first().click();
  await expect(box).toHaveValue("");
  expect(sent).toHaveLength(1);
});

test("the receipt's reason: words typed while the last one is sent stay whole", async ({ page }) => {
  await start(page, { at: "/trips/T2008" });
  let release = () => undefined as void;
  const gate = new Promise<void>((done) => { release = done; });
  const reasons: string[] = [];
  await page.route(`${API}/api/v1/admin/trips/T2008/receipt/resend`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    reasons.push((route.request().postDataJSON() as { reason: string }).reason);
    if (reasons.length === 1) await gate;
    return json(route, 200, {});
  });
  const box = money(page).getByLabel("Reason for resending");
  const button = money(page).getByRole("button", { name: "Resend receipt" });
  await box.fill("Lost");
  await button.click();
  await expect.poll(() => reasons.length).toBe(1);
  await typeOver(box, "New ");
  release();
  await expect(button).toBeEnabled();
  await typeOn(box, "address");
  await button.click();
  await expect.poll(() => reasons).toEqual(["Lost", "New address"]);
});

/** The own approval with the code, in the box that asked for it. */
async function ownCode(page: Page) {
  const modal = page.locator(".modal.open");
  if (await modal.count()) await modal.last().getByRole("button", { name: "Cancel" }).click();
  await expect(modal).toHaveCount(0);
  const code = page.getByTestId("self-approve").filter({ has: page.getByLabel("Your two-step code (only admin)") });
  await expect(code).toHaveCount(1);
  const reason = code.getByLabel("Reason", { exact: true });
  if (await reason.count()) await reason.fill("Checked");
  await code.getByLabel("Your two-step code (only admin)").fill("123456");
  await code.getByRole("button", { name: "Approve it myself" }).click();
}
const OWN_CODE = FORMS.filter((form) => form.name !== "money for the driver");

for (const form of FORMS) for (const again of ["", "9", "pasted 50"]) test(`${form.name}, own approval with the code${again ? `, the same amount typed again before it (${again})` : ""}: the amount is taken away, and a next press sends nothing`, async ({ page }) => {
  const { sent, release } = await start(page, form, "asks for the code", 2);
  const box = form.box(page);
  const amount = again === "9" ? "9" : "50";
  await box.fill(amount);
  await form.rest?.(page);
  await form.press(page);
  await expect.poll(() => sent.length).toBe(1);
  const modal = page.locator(".modal.open");
  if (await modal.count()) await modal.last().getByRole("button", { name: "Cancel" }).click();
  if (again === "9") await typeOver(box, "9");
  if (again === "pasted 50") { await box.click(); await box.press("Control+a"); await page.evaluate(() => document.execCommand("insertText", false, "50")); }
  await expect(box).toHaveValue(amount);
  await ownCode(page);
  await expect.poll(() => sent.length).toBe(2);
  release();
  await expect(box).toHaveValue("");
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  // Without an amount: the money buttons are off; an offer can still go out, without money.
  if (/offer|radar/.test(form.name)) {
    await form.press(page);
    await expect.poll(() => sent.length).toBe(3);
    expect(amountOf(sent[2]!.body) ?? sent[2]!.body["driverBonusMinor"]).toBeUndefined();
  } else {
    await expect(page.locator({
      refund: '[data-command="admin.trip.partRefund"]', "driver pay change": '[data-command="admin.trip.pay"]',
      "money to a rider's wallet": '[data-testid="live-wallet-credit"] [data-command="admin.rider.walletCredit"]', "money for the driver": '[data-testid="driver-bonus-box"] [data-command="admin.trip.driverBonus"]',
    }[form.name]!).first()).toBeDisabled();
    expect(sent).toHaveLength(2);
  }
  expect(sent.slice(0, 2).map((one) => amountOf(one.body))).toEqual([Number(amount) * 100, Number(amount) * 100]);
});

for (const form of OWN_CODE) test(`${form.name}, own approval with the code: 75 typed while it is sent stays`, async ({ page }) => {
  const { sent, release } = await start(page, form, "asks for the code", 2);
  const box = form.box(page);
  await box.fill("7");
  await form.rest?.(page);
  await form.press(page);
  await expect.poll(() => sent.length).toBe(1);
  await ownCode(page);
  await expect.poll(() => sent.length).toBe(2);
  await typeOver(box, "7");
  release();
  await expect(page.getByTestId("self-approve").first()).toBeVisible();
  await page.waitForTimeout(600);
  await typeOn(box, "5");
  await expect(box).toHaveValue("75");
});

test("refund, own approval with the code that still waits for a second admin: the boxes stay, as after the ordinary press", async ({ page }) => {
  const form = FORMS[0]!;
  let posts = 0;
  const { sent, release } = await start(page, { ...form, answer: (path, method) => (method === "POST" && path.endsWith("/refund") && ++posts ? { status: "pending_approval", approvalId: "apr_1" } : undefined) }, "asks for the code", 2);
  const box = form.box(page);
  await box.fill("50");
  await form.rest?.(page);
  await form.press(page);
  await expect.poll(() => sent.length).toBe(1);
  await ownCode(page);
  release();
  await expect(money(page).getByTestId("self-approve").first()).toContainText("Over the limit: waiting for a second admin.");
  await expect(box).toHaveValue("50");
});
