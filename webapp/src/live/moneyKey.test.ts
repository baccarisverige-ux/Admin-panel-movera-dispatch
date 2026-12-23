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
    await moneyPost(client, "x:1", "/p", { a: 2 });
    assert.equal(sent[1]!.key === sent[0]!.key, !definite, `${name}: same key = ${!definite}`);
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
      if (/\.post\b[^(]*\(/.test(line) && MONEY.test(line)) found.push(`${file.slice(root.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});
