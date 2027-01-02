import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ApiError, apiRequest } from "../api/httpClient.ts";
import { forgetMoneyKeys, moneyPost } from "./moneyKey.ts";

/**
 * L-ADMIN-MONEY-SENT-TWICE (CRITICAL, leading 11:59; supervisor's NO on #519): a money press that got no definite answer
 * (timeout, lost connection, 5xx, 429) must repeat THE SAME request: the same Idempotency-Key and the same body bytes
 * (the server replays its first answer only for an identical body, src/http/idempotency.ts). A re-read of the ride that
 * changes expectedVersion must not make a new request. A new key only after a definite answer.
 */
type Sent = { path: string; key: string; body: string };
function fakeClient(answers: Array<() => unknown>) {
  const sent: Sent[] = [];
  return {
    sent,
    client: {
      post: async <T,>(path: string, body?: unknown, idempotencyKey?: string) => {
        sent.push({ path, key: idempotencyKey ?? "", body: JSON.stringify(body) });
        const next = answers.shift();
        if (!next) throw new Error("no answer");
        return next() as T;
      },
    },
  };
}
const timeout = () => { throw new ApiError(0, "The server did not confirm it in time.", { retryable: true }); };
const ok = (body: unknown) => () => body;

test("timeout, the page reads the ride again (new expectedVersion), second press: the same key AND the first body", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout, ok({ refundId: "RF1" })]);
  await assert.rejects(moneyPost(client, "refund:T1", "/admin/trips/T1/refund", { expectedVersion: 4, amount: { amountMinor: 5000, currency: "SEK" }, reason: "late" }));
  const answer = await moneyPost(client, "refund:T1", "/admin/trips/T1/refund", { expectedVersion: 5, amount: { amountMinor: 5000, currency: "SEK" }, reason: "late" });
  assert.deepEqual(answer, { refundId: "RF1" });
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.key, sent[0]!.key);
  assert.equal(sent[1]!.body, sent[0]!.body, "the first body is sent again, byte for byte");
  assert.ok(sent[0]!.key.length >= 16);
});

test("after a definite answer the next press is a new request (new key, the new body)", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([ok({}), ok({})]);
  await moneyPost(client, "pay:T1", "/admin/trips/T1/driver-pay", { amount: 1 });
  await moneyPost(client, "pay:T1", "/admin/trips/T1/driver-pay", { amount: 2 });
  assert.notEqual(sent[1]!.key, sent[0]!.key);
  assert.match(sent[1]!.body, /"amount":2/);
});

test("which answers are definite: 2xx and a plain 4xx are; no answer, 5xx, 429 and a reused-key 409 are not", async () => {
  const cases: Array<[string, () => unknown, boolean]> = [
    ["400", () => { throw new ApiError(400, "bad", { code: "invalid_request" }); }, true],
    ["409 version", () => { throw new ApiError(409, "stale", { code: "conflict", reason: "version_conflict" }); }, true],
    ["403", () => { throw new ApiError(403, "no", { code: "forbidden" }); }, true],
    ["0 lost", () => { throw new ApiError(0, "lost", { retryable: true }); }, false],
    ["503", () => { throw new ApiError(503, "down", { code: "unavailable", retryable: true }); }, false],
    ["500", () => { throw new ApiError(500, "boom", { code: "internal" }); }, false],
    ["429", () => { throw new ApiError(429, "slow", { code: "rate_limited", retryable: true }); }, false],
    ["409 reused key", () => { throw new ApiError(409, "reused", { code: "conflict", reason: "idempotency_key_reused" }); }, false],
  ];
  for (const [name, first, definite] of cases) {
    forgetMoneyKeys();
    const { client, sent } = fakeClient([first, ok({})]);
    await assert.rejects(moneyPost(client, "x:1", "/p", { a: 1 }), name);
    await moneyPost(client, "x:1", "/p", { a: 1 });
    assert.equal(sent[1]!.key === sent[0]!.key, !definite, `${name}: same key = ${!definite}`);
  }
});

test("a code typed after a refusal that ran nothing goes with the same request; after an unknown answer the first body stays", async () => {
  const busy = () => { throw new ApiError(503, "The server is busy.", { code: "unavailable", reason: "server_busy", retryable: true }); };
  const slow = () => { throw new ApiError(429, "slow", { code: "rate_limited", retryable: true }); };
  const signedOut = () => { throw new ApiError(401, "sign in", { code: "unauthenticated" }); };
  const down = () => { throw new ApiError(503, "The service is down.", { code: "unavailable", retryable: true }); };
  const body = (code: string) => ({ amount: 1, secondFactor: { totpCode: code } });
  for (const [name, first, second, fresh] of [["busy", busy, null, true], ["429", slow, null, true], ["401", signedOut, null, true], ["503 without a reason", down, null, false], ["lost", timeout, null, false], ["lost, then busy", timeout, busy, false]] as const) {
    forgetMoneyKeys();
    const { client, sent } = fakeClient(second ? [first, second, ok({})] : [first, ok({})]);
    await assert.rejects(moneyPost(client, "x:1", "/p", body("111111")), name);
    if (second) await assert.rejects(moneyPost(client, "x:1", "/p", body("222222")), name);
    await moneyPost(client, "x:1", "/p", body("333333"));
    assert.equal(new Set(sent.map((one) => one.key)).size, 1, `${name}: one key`);
    assert.equal(sent.at(-1)!.body, JSON.stringify(body(fresh ? "333333" : "111111")), name);
  }
});

test("while a request is on its way, and after one of its sends was lost, only the same bytes go under its key; only a refusal that ran nothing lets another code go", async () => {
  const body = (code?: string) => ({ amount: 1, ...(code ? { secondFactor: { totpCode: code } } : {}) });
  const busy = new ApiError(503, "The server is busy.", { code: "unavailable", reason: "server_busy", retryable: true });
  const lost = new ApiError(0, "no answer", { retryable: true });
  for (const [name, first, late, third] of [
    ["a code, then another code; the first is lost", "111111", lost, "111111"],
    ["no code, then a code; the first is lost", undefined, lost, undefined],
    ["a code, then another code; the first ran nothing", "111111", busy, "333333"],
  ] as const) {
    forgetMoneyKeys();
    let end!: (error: unknown) => void;
    const sent: { body: string; key: string }[] = [];
    const answers = [() => new Promise((_resolve, reject) => { end = reject; }), () => Promise.reject(busy), () => Promise.resolve({})];
    const client = { post: (_path: string, sentBody?: unknown, key?: string) => answers[sent.push({ body: JSON.stringify(sentBody), key: key! }) - 1]!() as Promise<never> };
    const one = assert.rejects(moneyPost(client, "x:1", "/p", body(first)), name);
    await assert.rejects(moneyPost(client, "x:1", "/p", body("222222")), name); // pressed while the first is on its way; refused busy
    end(late);
    await one;
    await moneyPost(client, "x:1", "/p", body("333333"));
    assert.equal(new Set(sent.map((each) => each.key)).size, 1, `${name}: one key`);
    assert.deepEqual(sent.map((each) => each.body), [body(first), body(first), body(third)].map((each) => JSON.stringify(each)), name);
  }
});

test("each money command and target has its own key", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout, timeout]);
  await assert.rejects(moneyPost(client, "refund:T1", "/a", {}));
  await assert.rejects(moneyPost(client, "refund:T2", "/b", {}));
  assert.notEqual(sent[0]!.key, sent[1]!.key);
});

test("an answer whose body never ends times out (it does not hang the button)", async () => {
  const started = Date.now();
  await assert.rejects(
    apiRequest("https://staging.example", "/admin/trips/T1/refund", { method: "POST", body: "{}", timeoutMs: 30 }, async () => ({ ok: true, status: 200, json: () => new Promise<unknown>(() => undefined) })),
    (error: unknown) => error instanceof ApiError && error.status === 0 && error.retryable === true && /did not confirm it in time/.test(error.message),
  );
  assert.ok(Date.now() - started < 2000);
});

// "Look for others yourself": no screen sends a money command with a fresh key per press any more.
const MONEY = /\/(refund|driver-pay|wallet-credit|driver-bonus|reverse-no-show|stripe-refund|payouts\/runs\/approve|approvals\/|refunds\/[^`"]*\/paid|payouts\/[^`"]*\/paid)|"\/admin\/payouts"/;
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => { const p = join(dir, name); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\./.test(name) && !/demo|Demo/.test(name) ? [p] : []; });
}
test("every money command goes through moneyPost (none uses client.post)", () => {
  const root = new URL("..", import.meta.url).pathname;
  const found: string[] = [];
  for (const file of files(root)) {
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      // Also a hand-made POST (client.json with method "POST" and its own key): the session refuses that key, so the
      // button would never work (found when "It is given back" f451e1a2 met main).
      const handPost = /\.json\b[^(]*\(/.test(line) && /method:\s*"POST"/.test(line);
      if ((/\.post\b[^(]*\(/.test(line) || handPost) && MONEY.test(line)) found.push(`${file.slice(root.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

// ---- L's NO on 7aa14640 (critical): "WRONG AMOUNT". The open request is tied to its body; a changed form or an old
// open request stops and asks the admin; never a silent send of another amount.
import { MoneyHeldError, dropHeld, heldMoneyRequests, moneyOpen, resendHeld, setMoneyClock, setMoneyOwner, subscribeHeld, subscribeRecord } from "./moneyKey.ts";

test("L proof 1: refund 100,00 no answer, the form now says 50,00: nothing is sent, the admin is asked", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout, ok({ refundId: "RF1", amount: { amountMinor: 10000, currency: "SEK" } })]);
  const body = (minor: number, v: number) => ({ expectedVersion: v, amount: { amountMinor: minor, currency: "SEK" }, reason: "late" });
  await assert.rejects(moneyPost(client, "refund:T1", "/admin/trips/T1/refund", body(10000, 4)));
  await assert.rejects(moneyPost(client, "refund:T1", "/admin/trips/T1/refund", body(5000, 5)), (e: unknown) => e instanceof MoneyHeldError);
  assert.equal(sent.length, 1, "the 50,00 press sends nothing");
  const held = heldMoneyRequests();
  assert.equal(held.length, 1);
  assert.deepEqual(held[0]!.amount, { amountMinor: 10000, currency: "SEK" });
  // The admin picks "send the earlier one again": the first body, the first key; the answer's amount is what was sent.
  const done = await resendHeld(held[0]!.intent);
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.key, sent[0]!.key);
  assert.equal(sent[1]!.body, sent[0]!.body);
  assert.deepEqual(done.amount, { amountMinor: 10000, currency: "SEK" });
  assert.equal(heldMoneyRequests().length, 0);
});

test("L proof 1b (owner 2 Jan 2027): a kept request leaves only by an answer: nothing else here forgets it; then the 50,00 press goes with a NEW key and its own body", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout, timeout, ok({}), ok({})]);
  await assert.rejects(moneyPost(client, "refund:T1", "/p", { amount: { amountMinor: 10000, currency: "SEK" } }));
  await assert.rejects(moneyPost(client, "refund:T1", "/p", { amount: { amountMinor: 5000, currency: "SEK" } }));
  const held = heldMoneyRequests()[0]!.intent;
  await assert.rejects(resendHeld(held)); // no answer again: it stays kept
  assert.equal(heldMoneyRequests().length, 1);
  dropHeld(held); // only a request of 23 hours ago can be dropped (1b ii): this one stays
  assert.equal(heldMoneyRequests().length, 1);
  assert.equal(heldMoneyRequests()[0]!.canDrop, false);
  await resendHeld(held);
  assert.equal(heldMoneyRequests().length, 0);
  await moneyPost(client, "refund:T1", "/p", { amount: { amountMinor: 5000, currency: "SEK" } });
  assert.deepEqual([sent[1]!.key, sent[2]!.key], [sent[0]!.key, sent[0]!.key]);
  assert.notEqual(sent[3]!.key, sent[0]!.key);
  assert.match(sent[3]!.body, /"amountMinor":5000/);
});

test("L proof 2: wallet credit 100,00 at 10:00 no answer; 200,00 at 15:00: nothing is sent, the admin is asked (no false 'Added 200,00')", async () => {
  forgetMoneyKeys();
  let now = Date.parse("2026-12-23T10:00:00Z");
  setMoneyClock(() => now);
  const { client, sent } = fakeClient([timeout]);
  await assert.rejects(moneyPost(client, "wallet-credit:R1", "/w", { expectedVersion: 3, amount: { amountMinor: 10000, currency: "SEK" } }));
  now = Date.parse("2026-12-23T15:00:00Z");
  await assert.rejects(moneyPost(client, "wallet-credit:R1", "/w", { expectedVersion: 3, amount: { amountMinor: 20000, currency: "SEK" } }), (e: unknown) => e instanceof MoneyHeldError);
  assert.equal(sent.length, 1);
  setMoneyClock(Date.now);
});

test("an END: an open request older than 15 minutes is never sent again silently, even with the same form", async () => {
  forgetMoneyKeys();
  let now = Date.parse("2026-12-23T10:00:00Z");
  setMoneyClock(() => now);
  const { client, sent } = fakeClient([timeout, ok({})]);
  await assert.rejects(moneyPost(client, "pay:T1", "/p", { amount: 1 }));
  now += 14 * 60_000;
  await moneyPost(client, "pay:T1", "/p", { amount: 1 }); // within 15 min, the same form: the same request goes again
  assert.equal(sent[1]!.key, sent[0]!.key);
  forgetMoneyKeys();
  const second = fakeClient([timeout]);
  await assert.rejects(moneyPost(second.client, "pay:T1", "/p", { amount: 1 }));
  now += 16 * 60_000;
  await assert.rejects(moneyPost(second.client, "pay:T1", "/p", { amount: 1 }), (e: unknown) => e instanceof MoneyHeldError);
  assert.equal(second.sent.length, 1);
  setMoneyClock(Date.now);
});

// ---- Supervisor's NO on 2e842038 (leading 14:41). Red first for each.
import { isMoneyCall, isMoneyKey, nameOf, whatOf } from "./moneyKey.ts";

test("1 CRITICAL: Approve gets no answer, then Reject with the same empty note: NOTHING is sent (the path differs), the box asks", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout]);
  await assert.rejects(moneyPost(client, "approval:A1", "/admin/approvals/A1/approve", {}));
  await assert.rejects(moneyPost(client, "approval:A1", "/admin/approvals/A1/reject", {}), (e: unknown) => e instanceof MoneyHeldError);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.path, "/admin/approvals/A1/approve");
});

test("2/3/5 CRITICAL: every money path is a money call, wherever the path is built (reservations, assign or radar with money, owed, adjustments)", () => {
  for (const path of [
    "/admin/trips/T1/driver-bonus", "/admin/trips/T1/refund", "/admin/trips/T1/driver-pay", "/admin/trips/T1/adjust", "/admin/trips/T1/reverse-no-show",
    "/admin/riders/R1/wallet-credit", "/admin/riders/R1/fees/T1/stripe-refund", "/admin/riders/R1/fees/T1/mark-paid",
    "/admin/drivers/D1/paid-movera", "/admin/drivers/D1/payout-adjustments", "/admin/payouts", "/admin/payouts/runs/approve", "/admin/payouts/P1/paid",
    "/admin/refunds/RF1/paid", "/admin/refunds/card-failed/F1/let-rider-choose", "/admin/approvals/A1/approve", "/admin/approvals/A1/reject",
  ]) assert.equal(isMoneyCall("POST", path, {}), true, path);
  assert.equal(isMoneyCall("POST", "/admin/trips/T1/assign", { driverId: "D1", driverBonus: { amountMinor: 1000, currency: "SEK" } }), true);
  assert.equal(isMoneyCall("POST", "/admin/trips/T1/radar-group", { groupId: "g", driverBonus: { amountMinor: 1000, currency: "SEK" } }), true);
  assert.equal(isMoneyCall("POST", "/admin/trips/T1/assign", { driverId: "D1" }), false, "an offer without money is not money");
  assert.equal(isMoneyCall("GET", "/admin/payouts", undefined), false);
  assert.equal(isMoneyCall("POST", "/admin/trips/T1/pin/unlock", {}), false);
});

test("keys made here are known as kept money keys; any other is not", async () => {
  assert.equal(isMoneyKey("not-ours"), false);
  forgetMoneyKeys();
  const { client, sent } = fakeClient([ok({})]);
  await moneyPost(client, "refund:T9", "/admin/trips/T9/refund", {});
  assert.equal(isMoneyKey(sent[0]!.key), true);
});

test("4 MEDIUM: a 401 is not a definite answer: the request stays open (same key next time)", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([() => { throw new ApiError(401, "Sign in again.", { code: "unauthenticated" }); }, ok({})]);
  await assert.rejects(moneyPost(client, "refund:T1", "/admin/trips/T1/refund", { a: 1 }));
  await moneyPost(client, "refund:T1", "/admin/trips/T1/refund", { a: 1 });
  assert.equal(sent[1]!.key, sent[0]!.key);
});

test("6 MEDIUM: the box names WHAT: the action and the ride / rider / driver", () => {
  assert.deepEqual((({ action, target }) => ({ action, target }))(whatOf("/admin/trips/T1/refund")), { action: "Refund", target: "Ride T1" });
  assert.deepEqual((({ action, target }) => ({ action, target }))(whatOf("/admin/riders/R1/wallet-credit")), { action: "Wallet credit", target: "Rider R1" });
  assert.deepEqual((({ action, target }) => ({ action, target }))(whatOf("/admin/drivers/D1/paid-movera")), { action: "Driver paid Movera", target: "Driver D1" });
  assert.deepEqual((({ action, target }) => ({ action, target }))(whatOf("/admin/approvals/A1/reject")), { action: "Reject", target: "Approval A1" });
  const held = (forgetMoneyKeys(), heldMoneyRequests());
  assert.equal(held.length, 0);
});

// ---- L's NO on a3e07315: one command + target = one kept request, whatever screen sends it.
test("same path from two callers (DriverBonusBox and a reservation raise): the same key, one send; a changed amount asks", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout, ok({})]);
  const body = { expectedVersion: 3, amount: { amountMinor: 5000, currency: "SEK" } };
  await assert.rejects(moneyPost(client, "driver-bonus:T1", "/admin/trips/T1/driver-bonus", body));
  await moneyPost(client, "reservation:/admin/trips/T1/driver-bonus", "/admin/trips/T1/driver-bonus", { ...body, expectedVersion: 4 });
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.key, sent[0]!.key);
  assert.equal(sent[1]!.body, sent[0]!.body);
});

test("Approve and Reject of one approval stay ONE kept request (never two sends)", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout]);
  await assert.rejects(moneyPost(client, "any-name", "/admin/approvals/A1/approve", {}));
  await assert.rejects(moneyPost(client, "other-name", "/admin/approvals/A1/reject", {}), (e: unknown) => e instanceof MoneyHeldError);
  assert.equal(sent.length, 1);
});

test("the guard knows the card refund 'it is given back' path", () => {
  assert.equal(isMoneyCall("POST", "/admin/refunds/card-failed/F1/given-back", { note: "x" }), true);
});

// ---- L (small, safe side): payouts and payout runs name their target from the body.
test("payout create for driver 2 is not held by driver 1's open payout; a run of another country or period neither", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout, ok({}), timeout, ok({})]);
  await assert.rejects(moneyPost(client, "x", "/admin/payouts", { driverId: "D1", from: "2026-12-01", to: "2026-12-07" }));
  await moneyPost(client, "x", "/admin/payouts", { driverId: "D2", from: "2026-12-01", to: "2026-12-07" });
  assert.equal(sent.length, 2);
  assert.notEqual(sent[1]!.key, sent[0]!.key);
  await assert.rejects(moneyPost(client, "x", "/admin/payouts/runs/approve", { country: "SE", periodEnd: "2026-12-07" }));
  await moneyPost(client, "x", "/admin/payouts/runs/approve", { country: "FR", periodEnd: "2026-12-07" });
  assert.equal(sent.length, 4);
  assert.equal(nameOf("/admin/payouts", { driverId: "D1", from: "a", to: "b" }), "POST /admin/payouts driver=D1 from=a to=b");
  assert.equal(nameOf("/admin/payouts/runs/approve", { country: "SE", periodEnd: "p" }), "POST /admin/payouts/runs/approve country=SE periodEnd=p");
});

// ---- Cleaning fee joined to the kept key: approve and refuse of one claim are one kept request, and the guard knows both.
test("cleaning claim approve/refuse: money calls; one name per claim, so Refuse after an unanswered Approve asks", async () => {
  assert.equal(isMoneyCall("POST", "/admin/cleaning-claims/C1/approve", { amountMinor: 30000 }), true);
  assert.equal(isMoneyCall("POST", "/admin/cleaning-claims/C1/refuse", { note: "x" }), true);
  assert.equal(nameOf("/admin/cleaning-claims/C1/approve"), nameOf("/admin/cleaning-claims/C1/refuse"));
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout]);
  await assert.rejects(moneyPost(client, "a", "/admin/cleaning-claims/C1/approve", { amountMinor: 30000 }));
  await assert.rejects(moneyPost(client, "b", "/admin/cleaning-claims/C1/refuse", { note: "x" }), (e: unknown) => e instanceof MoneyHeldError);
  assert.equal(sent.length, 1);
});

test("the box names a cleaning claim's action and target", () => {
  assert.deepEqual((({ action, target }) => ({ action, target }))(whatOf("/admin/cleaning-claims/C1/approve")), { action: "Cleaning fee: approve the claim", target: "Cleaning claim C1" });
  assert.deepEqual((({ action, target }) => ({ action, target }))(whatOf("/admin/cleaning-claims/C1/refuse")), { action: "Cleaning fee: refuse", target: "Cleaning claim C1" });
});

// ---- ORDER 28 step 1b (owner 2 Jan 2027): a kept request belongs to the admin who pressed.
test("a kept request is its admin's own: another admin neither sees it nor sends it, and it is there again for the first", async () => {
  const own = (await import("./moneyKey.ts")) as unknown as { setMoneyOwner: (adminId: string | null) => void };
  assert.equal(typeof own.setMoneyOwner, "function");
  forgetMoneyKeys();
  const { client, sent } = fakeClient([timeout, ok({ done: "second" }), ok({ done: "first" })]);
  const body = (minor: number) => ({ expectedVersion: 1, amount: { amountMinor: minor, currency: "SEK" } });
  own.setMoneyOwner("A1");
  await assert.rejects(moneyPost(client, "w", "/admin/riders/R1/wallet-credit", body(10000)));
  await assert.rejects(moneyPost(client, "w", "/admin/riders/R1/wallet-credit", body(5000)), (e: unknown) => e instanceof MoneyHeldError);
  const held = heldMoneyRequests()[0]!.intent;
  let told = 0;
  const stop = subscribeHeld(() => { told += 1; });
  own.setMoneyOwner(null);
  assert.deepEqual(heldMoneyRequests(), [], "signed out: nothing is shown");
  own.setMoneyOwner("A2");
  assert.ok(told >= 2, "the box is told of each change");
  stop();
  assert.deepEqual(heldMoneyRequests(), []);
  await resendHeld(held);
  assert.equal(sent.length, 1, "another admin cannot send it");
  assert.equal(moneyOpen("/admin/riders/R1/wallet-credit", body(10000)), false);
  await moneyPost(client, "w", "/admin/riders/R1/wallet-credit", body(10000));
  assert.notEqual(sent[1]!.key, sent[0]!.key, "the second admin's own press is a request of their own");
  own.setMoneyOwner("A1");
  assert.equal(heldMoneyRequests().length, 1, "the second admin's answer does not end the first one's request");
  await resendHeld(held);
  assert.deepEqual([sent[2]!.key, sent[2]!.body], [sent[0]!.key, sent[0]!.body]);
  assert.equal(heldMoneyRequests().length, 0);
  own.setMoneyOwner(null);
});

test("both rules together: a new code goes under the old key only after a refusal that ran nothing, and only for the admin who pressed", async () => {
  forgetMoneyKeys();
  const busy = () => { throw new ApiError(503, "Busy.", { code: "unavailable", reason: "server_busy", retryable: true }); };
  const { client, sent } = fakeClient([busy, ok({}), timeout, timeout]);
  const body = (code: string) => ({ expectedVersion: 1, amount: { amountMinor: 10000, currency: "SEK" }, secondFactor: { totpCode: code } });
  const press = (code: string) => moneyPost(client, "w", "/admin/riders/R1/wallet-credit", body(code));
  const code = (index: number) => (JSON.parse(sent[index]!.body) as { secondFactor: { totpCode: string } }).secondFactor.totpCode;
  setMoneyOwner("A1");
  await assert.rejects(press("111111"));
  setMoneyOwner("A2");
  await press("222222"); // the second admin's own request: another key, their own code
  setMoneyOwner("A1");
  await assert.rejects(press("333333")); // nothing ran before: the first admin's key with the new code
  await assert.rejects(press("444444")); // that one was lost: now only the same bytes go again
  assert.notEqual(sent[1]!.key, sent[0]!.key);
  assert.deepEqual([sent[2]!.key, sent[3]!.key], [sent[0]!.key, sent[0]!.key]);
  assert.deepEqual([code(0), code(1), code(2), code(3)], ["111111", "222222", "333333", "333333"]);
  setMoneyOwner(null);
  forgetMoneyKeys();
});

// ---- ORDER 28 step 1b (ii): a kept request survives a reload and is known in the admin's other tabs; what the browser
// keeps is the key, the path, the time, the admin's id, the amount and the target's ids: never a text or a code.
type Tab = typeof import("./moneyKey.ts") & { setMoneyOwner: (id: string | null) => void; setMoneyStorage: (s: unknown) => void; storedMoneyChanged: (key: string | null, value: string | null) => void };
let tabs = 0;
/** A tab of its own (or the same one after a reload): its own memory, the browser's one storage. */
async function tab(storage: unknown, admin = "A1"): Promise<Tab> {
  const file = `./moneyKey.ts?tab=${++tabs}`;
  const made = (await import(file)) as Tab;
  made.setMoneyStorage(storage);
  made.setMoneyOwner(admin);
  return made;
}
function browserStorage() {
  const map = new Map<string, string>();
  return { map, get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
}
const REFUND = "/admin/trips/T1/refund";
const refundBody = (minor: number) => ({ expectedVersion: 4, amount: { amountMinor: minor, currency: "SEK" }, reason: "Sara Svensson called", secondFactor: { totpCode: "123456" } });

test("1b ii: after a reload the same form sends nothing, the box shows it without a send button, everything else is free", async () => {
  const storage = browserStorage();
  const before = await tab(storage);
  const lost = fakeClient([timeout]);
  await assert.rejects(before.moneyPost(lost.client, "", REFUND, refundBody(10000)));
  const after = await tab(storage);
  const shown = after.heldMoneyRequests();
  assert.equal(shown.length, 1);
  assert.deepEqual([shown[0]!.action, shown[0]!.targetId, shown[0]!.amount, shown[0]!.canSend], ["Refund", "T1", { amountMinor: 10000, currency: "SEK" }, false]);
  const next = fakeClient([ok({}), ok({}), ok({})]);
  for (const minor of [10000, 5000]) await assert.rejects(after.moneyPost(next.client, "", REFUND, refundBody(minor)), (e: unknown) => e instanceof after.MoneyHeldError);
  assert.equal(after.moneyOpen(REFUND, refundBody(10000)), true);
  assert.deepEqual(await after.resendHeld(shown[0]!.intent), { answer: null, amount: null });
  assert.equal(next.sent.length, 0, "nothing was sent");
  await after.moneyPost(next.client, "", "/admin/trips/T2/refund", refundBody(10000));
  await after.moneyPost(next.client, "", "/admin/trips/T1/driver-pay", { change: { amountMinor: 1, currency: "SEK" }, reason: "x" });
  assert.equal(next.sent.length, 2);
  assert.equal(storage.map.size, 1, "an answered request leaves nothing behind");
});

test("1b ii: what the browser keeps holds no text, no code and no whole body", async () => {
  const storage = browserStorage();
  const one = await tab(storage);
  await assert.rejects(one.moneyPost(fakeClient([timeout]).client, "", REFUND, refundBody(10000)));
  assert.equal(storage.map.size, 1);
  const [[name, text]] = [...storage.map.entries()] as [[string, string]];
  assert.ok(name.includes("A1"));
  for (const secret of ["Sara", "123456", "reason", "secondFactor", "expectedVersion"]) assert.ok(!`${name}${text}`.includes(secret), secret);
  assert.deepEqual(Object.keys(JSON.parse(text) as object).sort(), ["amount", "at", "intent", "key", "lost", "path"]);
});

test("1b ii: a second tab knows it; the tab that pressed sends it again; the answer ends it in both", async () => {
  const storage = browserStorage();
  const one = await tab(storage);
  const two = await tab(storage);
  const lost = fakeClient([timeout, ok({})]);
  await assert.rejects(one.moneyPost(lost.client, "", REFUND, refundBody(10000)));
  const other = fakeClient([ok({})]);
  await assert.rejects(two.moneyPost(other.client, "", REFUND, refundBody(10000)), (e: unknown) => e instanceof two.MoneyHeldError);
  assert.equal(two.heldMoneyRequests()[0]!.canSend, false);
  await one.moneyPost(lost.client, "", REFUND, refundBody(10000)); // the same form in its own tab: the same request, as before
  assert.equal(lost.sent[1]!.key, lost.sent[0]!.key);
  assert.equal(storage.map.size, 0);
  assert.deepEqual(two.heldMoneyRequests(), []);
  await two.moneyPost(other.client, "", REFUND, refundBody(10000));
  assert.equal(other.sent.length, 1);
});

test("1b ii: ended in another tab, the tab that pressed forgets it too; a browser wiped as a whole does not end it there", async () => {
  const storage = browserStorage();
  const one = await tab(storage);
  const { client, sent } = fakeClient([timeout, timeout, ok({})]);
  await assert.rejects(one.moneyPost(client, "", REFUND, refundBody(10000)));
  const [name] = [...storage.map.keys()];
  storage.map.clear();
  one.storedMoneyChanged(null, null);
  await assert.rejects(one.moneyPost(client, "", REFUND, refundBody(10000)));
  assert.equal(sent[1]!.key, sent[0]!.key);
  storage.map.clear();
  one.storedMoneyChanged(name!, null);
  await one.moneyPost(client, "", REFUND, refundBody(10000));
  assert.notEqual(sent[2]!.key, sent[0]!.key);
});

test("1b ii: a request on its way is not shown in the other tab as lost, and the same form waits there", async () => {
  const storage = browserStorage();
  let now = Date.parse("2026-12-23T10:00:00Z");
  const one = await tab(storage);
  const two = await tab(storage);
  for (const t of [one, two]) t.setMoneyClock(() => now);
  let answer!: (value: unknown) => void;
  const going = one.moneyPost({ post: <T,>() => new Promise<T>((done) => { answer = done as (value: unknown) => void; }) }, "", REFUND, refundBody(10000));
  assert.deepEqual(two.heldMoneyRequests(), []);
  const other = fakeClient([ok({})]);
  await assert.rejects(two.moneyPost(other.client, "", REFUND, refundBody(10000)), (e: unknown) => e instanceof two.MoneyHeldError);
  assert.equal(other.sent.length, 0);
  answer({});
  await going;
  assert.deepEqual([storage.map.size, two.heldMoneyRequests()], [0, []]);
  // A tab that was closed while it waited never says "lost": after a while the request counts as lost by itself.
  void one.moneyPost({ post: <T,>() => new Promise<T>(() => undefined) }, "", REFUND, refundBody(10000));
  now += 3 * 60_000;
  assert.equal(two.heldMoneyRequests().length, 1);
});

test("1b ii: after 23 hours (the server may have forgotten the key) it is never sent again and does not end by itself: only 'drop it' ends it, in every tab", async () => {
  const storage = browserStorage();
  let now = Date.parse("2026-12-23T10:00:00Z");
  const one = await tab(storage);
  const two = await tab(storage);
  for (const t of [one, two]) t.setMoneyClock(() => now);
  const { client, sent } = fakeClient([timeout, ok({})]);
  await assert.rejects(one.moneyPost(client, "", REFUND, refundBody(10000)));
  const state = (t: Tab) => t.heldMoneyRequests().map((item) => [item.canSend, item.canDrop]);
  now += 23 * 60 * 60_000 - 1000;
  await assert.rejects(one.moneyPost(client, "", REFUND, refundBody(10000)), (e: unknown) => e instanceof one.MoneyHeldError);
  assert.deepEqual([state(one), state(two)], [[[true, false]], [[false, false]]]);
  const { intent } = one.heldMoneyRequests()[0]!;
  one.dropHeld(intent);
  two.dropHeld(intent);
  assert.equal(two.heldMoneyRequests().length, 1, "before that age nothing is dropped unasked");
  now += 2000;
  assert.deepEqual([state(one), state(two)], [[[false, true]], [[false, true]]]);
  await assert.rejects(one.resendHeld(intent), (e: unknown) => e instanceof one.MoneyHeldError); // never "Sent." when nothing was sent
  now += 10 * 24 * 60 * 60_000;
  for (const t of [one, two]) await assert.rejects(t.moneyPost(client, "", REFUND, refundBody(10000)), (e: unknown) => e instanceof t.MoneyHeldError);
  assert.equal(sent.length, 1, "nothing was sent again");
  const [name] = [...storage.map.keys()];
  two.dropHeld(intent);
  one.storedMoneyChanged(name!, null); // what the browser tells the other tab
  assert.deepEqual([storage.map.size, state(one), state(two)], [0, [], []]);
  await one.moneyPost(client, "", REFUND, refundBody(10000));
  assert.notEqual(sent[1]!.key, sent[0]!.key);
});

test("1b ii: another admin in the same browser neither sees nor is held by it; a browser that keeps nothing works as before", async () => {
  const storage = browserStorage();
  const one = await tab(storage, "A1");
  await assert.rejects(one.moneyPost(fakeClient([timeout]).client, "", REFUND, refundBody(10000)));
  const other = await tab(storage, "A2");
  assert.deepEqual(other.heldMoneyRequests(), []);
  const free = fakeClient([ok({})]);
  await other.moneyPost(free.client, "", REFUND, refundBody(10000));
  assert.equal(free.sent.length, 1);
  assert.equal((await tab(storage, "A1")).heldMoneyRequests().length, 1);
  const blocked = { get length(): number { throw new Error("blocked"); }, key: () => { throw new Error("blocked"); }, getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
  const alone = await tab(blocked);
  const { client, sent } = fakeClient([timeout, ok({})]);
  await assert.rejects(alone.moneyPost(client, "", REFUND, refundBody(10000)));
  await alone.moneyPost(client, "", REFUND, refundBody(10000));
  assert.equal(sent[1]!.key, sent[0]!.key);
  // A broken entry is not read and holds nothing.
  const broken = browserStorage();
  const t = await tab(broken);
  await assert.rejects(t.moneyPost(fakeClient([timeout]).client, "", REFUND, refundBody(10000)));
  broken.map.set([...broken.map.keys()][0]!, "{not json");
  assert.deepEqual((await tab(broken)).heldMoneyRequests(), []);
});

test("1b ii: a kept entry without a readable time counts as too old: it holds the form, is never sent, and only 'drop it' ends it", async () => {
  for (const at of [undefined, null, "yesterday", 1e99]) {
    const storage = browserStorage();
    await assert.rejects((await tab(storage)).moneyPost(fakeClient([timeout]).client, "", REFUND, refundBody(10000)));
    const [[name, text]] = [...storage.map.entries()] as [[string, string]];
    storage.map.set(name, JSON.stringify({ ...(JSON.parse(text) as object), at }));
    const t = await tab(storage);
    assert.deepEqual(t.heldMoneyRequests().map((item) => [item.at, item.canSend, item.canDrop]), [[null, false, true]], String(at));
    const { client, sent } = fakeClient([ok({})]);
    await assert.rejects(t.moneyPost(client, "", REFUND, refundBody(10000)), (e: unknown) => e instanceof t.MoneyHeldError);
    assert.equal(sent.length, 0);
    t.dropHeld(t.heldMoneyRequests()[0]!.intent);
    assert.deepEqual([t.heldMoneyRequests(), storage.map.size], [[], 0]);
  }
});

// ---- ORDER 28 step 2 (owner 2 Jan 2027, "Ask server first"): "Drop it" first asks the server what became of the request.
type Ask = { path: string; body: { key: string; sentAgoMs: number }; idempotencyKey: string | undefined };
function settler(answers: Array<() => unknown>) {
  const asks: Ask[] = [];
  return { asks, client: { post: async <T,>(path: string, body?: unknown, idempotencyKey?: string) => { asks.push({ path, body: body as Ask["body"], idempotencyKey }); return answers.shift()!() as T; } } };
}
type SettleTab = Tab & { settleHeld: (client: unknown, key: string) => Promise<{ outcome: string; answer?: unknown; amount?: unknown }>; subscribeRecord: (listener: (id: string | null) => void) => () => void };
const shownIn = (t: Tab) => t.heldMoneyRequests().map((item) => [item.canSend, item.canDrop]);
/** A refund without an answer, seen in the tab that pressed (held there) and in a second tab. */
async function lostRefund(answers: Array<() => unknown> = []) {
  const storage = browserStorage();
  let now = Date.parse("2026-12-23T10:00:00Z");
  const one = (await tab(storage)) as SettleTab;
  const two = (await tab(storage)) as SettleTab;
  for (const t of [one, two]) t.setMoneyClock(() => now);
  const { client, sent } = fakeClient([timeout, ...answers]);
  await assert.rejects(one.moneyPost(client, "", REFUND, refundBody(10000)));
  await assert.rejects(one.moneyPost(client, "", REFUND, refundBody(5000)));
  return { storage, one, two, client, sent, later: (ms: number) => { now += ms; }, key: sent[0]!.key };
}
/** What the browser tells the other tab when an entry is gone. */
const told = (storage: ReturnType<typeof browserStorage>, t: Tab, key: string) => { assert.equal(storage.map.size, 0); t.storedMoneyChanged(`movera-admin-kept-money:A1:${key}`, null); };

test("step 2: 'ran' gives the first answer, also from a tab that did not press; it ends in every tab and the next press is a new request", async () => {
  for (const from of ["one", "two"] as const) {
    const s = await lostRefund([ok({})]);
    s.later(90_000);
    const first = { refundId: "RF1", amount: { amountMinor: 10000, currency: "SEK" } };
    const ask = settler([ok({ outcome: "ran", status: 201, answer: first })]);
    assert.equal(s[from].heldMoneyRequests()[0]!.key, s.key);
    const done = await s[from].settleHeld(ask.client, s.key);
    assert.deepEqual(done, { outcome: "ran", answer: first, amount: { amountMinor: 10000, currency: "SEK" } });
    assert.deepEqual(ask.asks, [{ path: "/admin/request-keys/settle", body: { key: s.key, sentAgoMs: 90_000 }, idempotencyKey: undefined }]);
    told(s.storage, from === "one" ? s.two : s.one, s.key);
    assert.deepEqual([shownIn(s.one), shownIn(s.two)], [[], []]);
    await s.one.moneyPost(s.client, "", REFUND, refundBody(5000));
    assert.notEqual(s.sent[1]!.key, s.key);
  }
});

test("step 2: 'never ran' and 'let go' end it: the dead key is never sent again, the form is free", async () => {
  for (const outcome of ["never_ran", "let_go"]) {
    const s = await lostRefund([ok({})]);
    const { intent } = s.one.heldMoneyRequests()[0]!;
    assert.equal((await s.one.settleHeld(settler([ok({ outcome })]).client, s.key)).outcome, outcome);
    told(s.storage, s.two, s.key);
    assert.deepEqual(await s.one.resendHeld(intent), { answer: null, amount: null });
    await s.one.moneyPost(s.client, "", REFUND, refundBody(10000));
    assert.equal(s.sent.filter((item) => item.key === s.key).length, 1);
  }
});

test("step 2: server busy, no answer, a refusal or an answer that is not understood: nothing changes and it can be asked again", async () => {
  const busy = () => { throw new ApiError(503, "Busy.", { code: "unavailable", reason: "server_busy", retryable: true }); };
  const refused = () => { throw new ApiError(400, "No.", { code: "invalid_request", reason: "idempotency_key_invalid" }); };
  const s = await lostRefund();
  const before = JSON.stringify([...s.storage.map]);
  for (const answer of [busy, timeout, refused, ok({}), ok(undefined), ok({ outcome: "something" })]) {
    await assert.rejects(s.one.settleHeld(settler([answer]).client, s.key), (e: unknown) => e instanceof ApiError);
    assert.deepEqual([shownIn(s.one), shownIn(s.two), JSON.stringify([...s.storage.map])], [[[true, false]], [[false, false]], before]);
  }
  assert.equal((await s.one.settleHeld(settler([ok({ outcome: "never_ran" })]).client, s.key)).outcome, "never_ran");
});

test("step 2: 'too old' from the server: no second sending any more, in any tab; only 'drop it' by hand", async () => {
  const s = await lostRefund();
  const { intent } = s.one.heldMoneyRequests()[0]!;
  assert.equal((await s.two.settleHeld(settler([ok({ outcome: "too_old" })]).client, s.key)).outcome, "too_old");
  s.one.storedMoneyChanged(...([...s.storage.map][0]! as [string, string]));
  assert.deepEqual([shownIn(s.one), shownIn(s.two)], [[[false, true]], [[false, true]]]);
  await assert.rejects(s.one.resendHeld(intent), (e: unknown) => e instanceof s.one.MoneyHeldError);
  assert.equal(s.sent.length, 1);
});

test("step 2: the server is never asked about a request of 23 hours ago, one without a readable time, or one from the future", async () => {
  const s = await lostRefund();
  const none = settler([]);
  s.later(23 * 60 * 60_000);
  for (const t of [s.one, s.two]) assert.equal((await t.settleHeld(none.client, s.key)).outcome, "too_old");
  const [[name, text]] = [...s.storage.map.entries()] as [[string, string]];
  for (const at of [null, Date.parse("2027-06-01T00:00:00Z")]) {
    s.storage.map.set(name, JSON.stringify({ ...(JSON.parse(text) as object), at }));
    assert.deepEqual(shownIn(s.two), [[false, true]]);
    assert.equal((await s.two.settleHeld(none.client, s.key)).outcome, "too_old");
  }
  assert.equal(none.asks.length, 0);
});

test("step 2: the age is a whole number of milliseconds; the last one asked about is just under 23 hours", async () => {
  for (const [ms, asked] of [[0, 0], [1234.9, 1234], [82_799_999, 82_799_999], [82_800_000, null], [82_800_001, null]] as const) {
    const s = await lostRefund();
    s.later(ms);
    const ask = settler([ok({ outcome: "let_go" })]);
    assert.equal((await s.one.settleHeld(ask.client, s.key)).outcome, asked === null ? "too_old" : "let_go");
    assert.deepEqual(ask.asks.map((item) => item.body.sentAgoMs), asked === null ? [] : [asked]);
  }
});

test("step 2: after 'Send the earlier one again' without an answer the age still counts from the first send", async () => {
  const s = await lostRefund([timeout]);
  s.later(60_000);
  await assert.rejects(s.one.resendHeld(s.one.heldMoneyRequests()[0]!.intent));
  assert.deepEqual(s.sent.map((item) => item.key), [s.key, s.key]);
  s.later(30_000);
  for (const t of [s.two, s.one]) {
    const ask = settler([() => { throw new ApiError(503, "Busy.", { code: "unavailable", reason: "server_busy", retryable: true }); }]);
    await assert.rejects(t.settleHeld(ask.client, s.key));
    assert.deepEqual(ask.asks.map((item) => item.body), [{ key: s.key, sentAgoMs: 90_000 }]);
  }
});

test("step 2: while the server is asked nothing with that key is sent, and while it is being sent it is not asked about", async () => {
  const s = await lostRefund();
  const { intent } = s.one.heldMoneyRequests()[0]!;
  let answer!: (value: unknown) => void;
  const slow = { post: <T,>() => new Promise<T>((done) => { answer = done as (value: unknown) => void; }) };
  const asking = s.one.settleHeld(slow, s.key);
  await assert.rejects(s.one.resendHeld(intent), (e: unknown) => e instanceof s.one.MoneyHeldError);
  await assert.rejects(s.one.moneyPost(s.client, "", REFUND, refundBody(10000)), (e: unknown) => e instanceof s.one.MoneyHeldError);
  const second = settler([]);
  await assert.rejects(s.one.settleHeld(second.client, s.key), (e: unknown) => e instanceof s.one.MoneyHeldError);
  answer({ outcome: "never_ran" });
  await asking;
  assert.equal(s.sent.length, 1);
  const r = await lostRefund();
  r.client.post = () => new Promise(() => undefined); // the second sending waits for its answer
  void r.one.resendHeld(intent);
  await assert.rejects(r.one.settleHeld(second.client, r.key), (e: unknown) => e instanceof r.one.MoneyHeldError);
  assert.equal(second.asks.length, 0);
});

test("step 2: an answer that comes after another admin signed in ends only the first admin's request", async () => {
  const s = await lostRefund();
  let answer!: (value: unknown) => void;
  const asking = s.one.settleHeld({ post: <T,>() => new Promise<T>((done) => { answer = done as (value: unknown) => void; }) }, s.key);
  s.one.setMoneyOwner("A2");
  await assert.rejects(s.one.moneyPost(fakeClient([timeout]).client, "", REFUND, refundBody(7000)));
  answer({ outcome: "never_ran" });
  await asking;
  assert.equal(s.storage.map.size, 1, "the second admin's own request stays");
  assert.equal((await tab(s.storage, "A2")).heldMoneyRequests().length, 1);
  assert.equal((await tab(s.storage, "A1")).heldMoneyRequests().length, 0);
});

test("step 2: the record is read again when an answer is lost, when it is settled and when another tab settles it", async () => {
  const storage = browserStorage();
  const one = (await tab(storage)) as SettleTab;
  const two = (await tab(storage)) as SettleTab;
  const reads = { one: 0, two: 0 };
  one.subscribeRecord(() => { reads.one += 1; });
  two.subscribeRecord(() => { reads.two += 1; });
  const { client, sent } = fakeClient([ok({}), timeout]);
  await one.moneyPost(client, "", "/admin/trips/T9/refund", refundBody(1));
  assert.deepEqual(reads, { one: 0, two: 0 }, "an answer that came is shown by its own form");
  await assert.rejects(one.moneyPost(client, "", REFUND, refundBody(10000)));
  assert.equal(reads.one, 1);
  const { key } = sent[1]!;
  two.storedMoneyChanged(...([...storage.map][0]! as [string, string]));
  assert.equal(reads.two, 1);
  await two.settleHeld(settler([ok({ outcome: "ran", status: 201, answer: {} })]).client, key);
  assert.equal(reads.two, 2);
  told(storage, one, key);
  assert.equal(reads.one, 2);
});

test("step 2: a driver pay change says its amount, more and less", async () => {
  for (const minor of [2000, -2000]) {
    const t = await tab(browserStorage());
    const { client } = fakeClient([timeout]);
    const pay = { change: { amountMinor: minor, currency: "SEK" }, reason: "Long wait" };
    await assert.rejects(t.moneyPost(client, "", "/admin/trips/T1/driver-pay", pay));
    await assert.rejects(t.moneyPost(client, "", "/admin/trips/T1/driver-pay", { ...pay, reason: "Other" }));
    assert.deepEqual(t.heldMoneyRequests()[0]!.amount, { amountMinor: minor, currency: "SEK" });
  }
});

// ---- ORDER 28b: every answer so far was a sure "nothing was started": a press with a changed form takes its place.
const refusal = (status: number, reason?: string) => () => { throw new ApiError(status, "No.", { code: "conflict", reason, retryable: true }); };
const typed = (minor: number) => ({ expectedVersion: 1, amount: { amountMinor: minor, currency: "SEK" }, reason: "r" });
const CREDIT = "/admin/riders/R1/wallet-credit";
for (const [name, answers] of [["signed out", [refusal(401)]], ["too many attempts", [refusal(429)]], ["server busy", [refusal(503, "server_busy")]], ["all three, one after the other", [refusal(401), refusal(429), refusal(503, "server_busy")]]] as const) test(`28b: after ${name} a corrected amount goes as its own request, and the first one is nowhere any more`, async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([...answers, ok({})]);
  for (let n = 0; n < answers.length; n += 1) await assert.rejects(moneyPost(client, "w", CREDIT, typed(100000)));
  assert.equal(moneyOpen(CREDIT, typed(10000)), false, "nothing was started: the ride is compared again before the press");
  await moneyPost(client, "w", CREDIT, typed(10000));
  const last = sent.at(-1)!;
  assert.match(last.body, /"amountMinor":10000/);
  assert.notEqual(last.key, sent[0]!.key);
  assert.deepEqual(heldMoneyRequests(), []);
  assert.equal(moneyOpen(CREDIT, typed(10000)), false);
});

test("28b: the other decision of the same request takes its place too; the same form keeps its key", async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([refusal(401), refusal(401), ok({})]);
  await assert.rejects(moneyPost(client, "a", "/admin/approvals/AP1/approve", {}));
  await assert.rejects(moneyPost(client, "a", "/admin/approvals/AP1/approve", {}));
  await moneyPost(client, "a", "/admin/approvals/AP1/reject", { note: "no" });
  assert.equal(sent[1]!.key, sent[0]!.key);
  assert.notEqual(sent[2]!.key, sent[0]!.key);
});

for (const [name, answers] of [["a 503 without a reason", [refusal(503)]], ["a 503 with another reason", [refusal(503, "payments_unavailable")]], ["no answer", [timeout]], ["no answer, then signed out", [timeout, refusal(401)]], ["signed out, then no answer", [refusal(401), timeout]], ["a server error, then too many attempts", [refusal(500), refusal(429)]]] as const) test(`28b: after ${name} a changed amount is held as before`, async () => {
  forgetMoneyKeys();
  const { client, sent } = fakeClient([...answers, ok({})]);
  for (let n = 0; n < answers.length; n += 1) await assert.rejects(moneyPost(client, "w", CREDIT, typed(100000)));
  await assert.rejects(moneyPost(client, "w", CREDIT, typed(10000)), (e: unknown) => e instanceof MoneyHeldError);
  assert.equal(sent.length, answers.length);
  assert.equal(heldMoneyRequests()[0]!.amount?.amountMinor, 100000);
  assert.equal(moneyOpen(CREDIT, typed(10000)), true);
});

test("28b: while a send is still on its way a changed amount is held, also when that one is refused afterwards; then it is free", async () => {
  forgetMoneyKeys();
  let refuse = () => {};
  const sent: string[] = [];
  const client = { post: <T,>(_path: string, body?: unknown) => { sent.push(JSON.stringify(body)); return sent.length === 1 ? new Promise<T>((_done, fail) => { refuse = () => fail(new ApiError(401, "No.", { code: "conflict", retryable: false })); }) : Promise.resolve({} as T); } };
  const first = moneyPost(client, "w", CREDIT, typed(100000));
  await new Promise((done) => setTimeout(done, 0));
  await assert.rejects(moneyPost(client, "w", CREDIT, typed(10000)), (e: unknown) => e instanceof MoneyHeldError);
  refuse();
  await assert.rejects(first);
  assert.equal(sent.length, 1);
  await moneyPost(client, "w", CREDIT, typed(10000));
  assert.match(sent[1]!, /"amountMinor":10000/);
  assert.deepEqual(heldMoneyRequests(), []);
});

test("28b: the fee refund to the card is held as before after server busy (it calls the card company on its way), and free after signed out", async () => {
  const path = "/admin/riders/R1/fees/T1/stripe-refund";
  for (const [refused, free] of [[refusal(503, "server_busy"), false], [refusal(401), true]] as const) {
    forgetMoneyKeys();
    const { client, sent } = fakeClient([refused, ok({})]);
    await assert.rejects(moneyPost(client, "w", path, { reason: "a" }));
    const next = moneyPost(client, "w", path, { reason: "b" });
    if (free) await next; else await assert.rejects(next, (e: unknown) => e instanceof MoneyHeldError);
    assert.equal(sent.length, free ? 2 : 1);
  }
});

test("a lost answer: only the pages of that record read again, so a list keeps the row with the open form; once it is known everything does", async () => {
  forgetMoneyKeys();
  const told: Array<string | null> = [];
  const stop = subscribeRecord((id) => { told.push(id); });
  const { client } = fakeClient([timeout, ok({}), timeout]);
  await assert.rejects(moneyPost(client, "", "/admin/trips/T9/refund", typed(1)));
  await moneyPost(client, "", "/admin/trips/T9/refund", typed(1));
  assert.deepEqual(told, ["T9", null]);
  await assert.rejects(moneyPost(client, "", "/admin/payouts", { driverId: "D1" }));
  assert.deepEqual(told, ["T9", null], "no record named: nothing reads again until it is known");
  stop();
});

// ---- ORDER 28c: the tab that pressed shows a lost request at once; the sentence of a stopped press ends with the request;
// an entry changed by hand is passed over.
test("28c: a lost answer stands in the box at once in the tab that pressed; the same form still goes again with the same key and ends it", async () => {
  const storage = browserStorage();
  const t = await tab(storage);
  const { client, sent } = fakeClient([timeout, ok({})]);
  await assert.rejects(t.moneyPost(client, "", REFUND, refundBody(10000)));
  assert.deepEqual(shownIn(t), [[true, false]]);
  await t.moneyPost(client, "", REFUND, refundBody(10000));
  assert.equal(sent[1]!.key, sent[0]!.key);
  assert.deepEqual([shownIn(t), storage.map.size], [[], 0]);
});

test("28c: a refusal before anything ran is no lost answer: no box in the tab that pressed", async () => {
  const t = await tab(browserStorage());
  const { client } = fakeClient([() => { throw new ApiError(429, "slow", { code: "rate_limited", retryable: true }); }]);
  await assert.rejects(t.moneyPost(client, "", REFUND, refundBody(10000)));
  assert.deepEqual(shownIn(t), []);
});

test("28c: a stopped press knows its request while it is kept, and no longer when it ended here or in another tab", async () => {
  type StopTab = SettleTab & { stillKept: (stopped: unknown) => boolean };
  for (const where of ["here", "there"] as const) {
    const s = await lostRefund([ok({})]);
    const [one, two] = [s.one, s.two] as [StopTab, StopTab];
    const stopped = await Promise.all([one, two].map((t) => t.moneyPost(s.client, "", REFUND, refundBody(5000)).then(() => null, (caught: unknown) => caught)));
    assert.deepEqual([one.stillKept(stopped[0]), two.stillKept(stopped[1])], [true, true]);
    const intent = one.heldMoneyRequests()[0]!.intent;
    if (where === "here") await one.resendHeld(intent);
    else { await two.settleHeld(settler([ok({ outcome: "never_ran" })]).client, s.key); told(s.storage, one, s.key); }
    assert.deepEqual([one.stillKept(stopped[0]), two.stillKept(stopped[1])], [false, false], where);
    // A later request of the same command, lost too, does not bring the old sentence back.
    await assert.rejects(one.moneyPost(fakeClient([timeout]).client, "", REFUND, refundBody(7000)));
    assert.deepEqual([shownIn(one), one.stillKept(stopped[0]), two.stillKept(stopped[1])], [[[true, false]], false, false], where);
  }
});

test("28d: the same form, stopped after a refusal that ran nothing, keeps its reason until the request ends; another form's reason goes", async () => {
  type StopTab = SettleTab & { stillKept: (stopped: unknown) => boolean };
  const t = (await tab(browserStorage())) as StopTab;
  let busy = (): void => undefined;
  const wait = new Promise<void>((done) => { busy = done; });
  const { client, sent } = fakeClient([async () => { await wait; throw new ApiError(503, "busy", { code: "unavailable", reason: "server_busy", retryable: true }); }, ok({})]);
  const press = (amountMinor: number) => t.moneyPost(client, "", REFUND, refundBody(amountMinor)).then(() => null, (caught: unknown) => caught);
  const first = press(10000);
  const other = await press(1000);
  assert.equal(t.stillKept(other), true);
  busy();
  await first;
  assert.equal(t.stillKept(other), false, "the other amount would go now");
  const same = await press(10000);
  assert.deepEqual([sent.length, t.stillKept(same), shownIn(t)], [1, true, [[true, false]]]);
  await t.resendHeld(t.heldMoneyRequests()[0]!.intent);
  assert.deepEqual([sent.length, sent[1]!.key === sent[0]!.key, t.stillKept(same), shownIn(t)], [2, true, false, []]);
});

test("28c: an entry changed by hand (a path that cannot be read, a name that is not its key's) is passed over; the good one stays", async () => {
  const s = await lostRefund();
  const [[name, text]] = [...s.storage.map.entries()] as [[string, string]];
  const entry = JSON.parse(text) as Record<string, unknown>;
  s.storage.map.set(name.replace(s.key, "broken-path-key"), JSON.stringify({ ...entry, key: "broken-path-key", path: "/admin/trips/%E0%A4%A/refund" }));
  s.storage.map.set(name.replace(s.key, "another-name"), text);
  assert.deepEqual(s.two.heldMoneyRequests().map((item) => item.key), [s.key]);
  await s.two.settleHeld(settler([ok({ outcome: "never_ran" })]).client, s.key);
  assert.deepEqual(s.two.heldMoneyRequests(), []);
});
