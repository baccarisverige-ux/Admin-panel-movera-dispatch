import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, type FetchLike, type FetchResponse } from "../api/httpClient.ts";
import { LIVE_SESSION_KEY, createLiveClient, idleExpired, resolveBase } from "./session.ts";
import type { AdminMe, AdminSession } from "./types.ts";

const ADMIN: AdminMe = {
  adminId: "A1",
  email: "owner@movera.se",
  name: "Owner",
  role: "super",
  permissions: ["overview.read", "drivers.read"],
  scope: { zones: "all" },
  idleTimeoutSeconds: 900,
  approvalExempt: true,
};

function session(access: string, refresh: string): AdminSession {
  return { accessToken: access, refreshToken: refresh, expiresIn: 900, actor: "admin", admin: ADMIN };
}

type Call = { url: string; method: string; headers: Headers; body: unknown };

function respond(status: number, body: unknown, headers: Record<string, string> = {}): FetchResponse {
  const map = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: { get: (name) => map.get(name.toLowerCase()) ?? null },
    blob: async () => new Blob([JSON.stringify(body)], { type: headers["Content-Type"] ?? "application/octet-stream" }),
  };
}

/** A fake server: a queue of answers, and every call recorded with its headers. */
function fakeServer(script: ((call: Call) => FetchResponse)[]) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = new Headers(init?.headers);
    const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), headers, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const next = script.shift();
    if (!next) throw new Error(`unexpected call ${call.method} ${url}`);
    return next(call);
  };
  return { calls, fetchImpl };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key), map };
}

test("sign-in posts e-mail and password without a bearer, keeps the tokens in sessionStorage and sends Bearer afterwards", async () => {
  const storage = memoryStorage();
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(200, { items: [], nextCursor: null }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test/", fetchImpl: server.fetchImpl, storage });
  const me = await client.signIn(" owner@movera.se ", "secret");
  assert.equal(me.adminId, "A1");
  assert.equal(server.calls[0]!.url, "http://api.test/api/v1/admin/auth/sign-in");
  assert.deepEqual(server.calls[0]!.body, { email: "owner@movera.se", password: "secret" });
  assert.equal(server.calls[0]!.headers.get("Authorization"), null, "no bearer on sign-in");
  assert.equal(server.calls[0]!.headers.get("X-Api-Version"), "0.5");
  assert.ok(server.calls[0]!.headers.get("Idempotency-Key"), "sign-in is a POST: it carries a key");
  const stored = JSON.parse(storage.map.get(LIVE_SESSION_KEY)!);
  assert.equal(stored.accessToken, "access-1");
  assert.equal(stored.admin.adminId, "A1");

  const page = await client.json<{ items: unknown[] }>("/admin/drivers?limit=50");
  assert.deepEqual(page.items, []);
  assert.equal(server.calls[1]!.url, "http://api.test/api/v1/admin/drivers?limit=50");
  assert.equal(server.calls[1]!.headers.get("Authorization"), "Bearer access-1");
  assert.ok(server.calls[1]!.headers.get("X-Request-Id"));
  assert.equal(server.calls[1]!.headers.get("Idempotency-Key"), null, "a GET has no key");
});

test("a 401 refreshes once with the rotated token and retries the same command; the refresh token moves", async () => {
  const storage = memoryStorage();
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(401, { code: "unauthenticated", message: "expired", requestId: "r1", retryable: false }),
    () => respond(200, session("access-2", "refresh-2")),
    () => respond(200, { driverId: "D1", version: 3 }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage });
  await client.signIn("owner@movera.se", "secret");
  const driver = await client.post<{ driverId: string }>("/admin/drivers/D1/status", { expectedVersion: 2, accountStatus: "active", note: "ok" });
  assert.equal(driver.driverId, "D1");
  assert.equal(server.calls.length, 4);
  assert.equal(server.calls[1]!.headers.get("Authorization"), "Bearer access-1");
  assert.equal(server.calls[2]!.url, "http://api.test/api/v1/admin/auth/refresh");
  assert.deepEqual(server.calls[2]!.body, { refreshToken: "refresh-1" });
  assert.equal(server.calls[2]!.headers.get("Authorization"), null, "refresh carries no bearer");
  assert.equal(server.calls[3]!.headers.get("Authorization"), "Bearer access-2");
  assert.equal(server.calls[3]!.headers.get("Idempotency-Key"), server.calls[1]!.headers.get("Idempotency-Key"), "the retry is the same command");
  assert.deepEqual(server.calls[3]!.body, { expectedVersion: 2, accountStatus: "active", note: "ok" });
  assert.equal(client.state()?.refreshToken, "refresh-2");
  assert.equal(JSON.parse(storage.map.get(LIVE_SESSION_KEY)!).accessToken, "access-2");
});

test("a failed refresh signs out: the tokens are gone, onSignedOut fires and the 401 is thrown", async () => {
  const storage = memoryStorage();
  const reasons: string[] = [];
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(401, { code: "unauthenticated", message: "expired", requestId: "r1", retryable: false }),
    () => respond(401, { code: "unauthenticated", message: "refresh used", requestId: "r2", retryable: false }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage, onSignedOut: (reason) => reasons.push(reason) });
  await client.signIn("owner@movera.se", "secret");
  await assert.rejects(client.json("/admin/drivers"), (error: unknown) => error instanceof ApiError && error.status === 401);
  assert.equal(server.calls.length, 3, "no retry after a failed refresh");
  assert.equal(client.state(), null);
  assert.equal(client.admin(), null);
  assert.equal(storage.map.has(LIVE_SESSION_KEY), false);
  assert.deepEqual(reasons, ["refresh_failed"]);
  await assert.rejects(client.json("/admin/drivers"), (error: unknown) => error instanceof ApiError && error.status === 401, "signed out: no call is made");
  assert.equal(server.calls.length, 3);
});

test("concurrent 401s share one refresh", async () => {
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(401, { code: "unauthenticated", message: "expired", requestId: "r1", retryable: false }),
    () => respond(401, { code: "unauthenticated", message: "expired", requestId: "r2", retryable: false }),
    () => respond(200, session("access-2", "refresh-2")),
    () => respond(200, { items: [], nextCursor: null }),
    () => respond(200, { items: [], nextCursor: null }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: null });
  await client.signIn("owner@movera.se", "secret");
  await Promise.all([client.json("/admin/drivers"), client.json("/admin/fleets")]);
  const refreshes = server.calls.filter((call) => call.url.endsWith("/admin/auth/refresh"));
  assert.equal(refreshes.length, 1);
  assert.equal(server.calls.at(-1)!.headers.get("Authorization"), "Bearer access-2");
});

test("sign-in errors are thrown as ApiError with the reason and Retry-After; the session stays empty", async () => {
  const server = fakeServer([
    () => respond(401, { code: "unauthenticated", message: "Unauthenticated", requestId: "r1", retryable: false, reason: "invalid_credentials" }),
    () => respond(429, { code: "rate_limited", message: "Locked", requestId: "r2", retryable: true }, { "Retry-After": "45" }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: null });
  await assert.rejects(client.signIn("owner@movera.se", "wrong"), (error: unknown) => error instanceof ApiError && error.status === 401 && error.reason === "invalid_credentials");
  await assert.rejects(client.signIn("owner@movera.se", "wrong"), (error: unknown) => error instanceof ApiError && error.status === 429 && error.retryAfterSeconds === 45);
  assert.equal(client.state(), null);
});

test("sign-out forgets the tokens first and revokes on the server (204); a 204 json() gives undefined", async () => {
  const storage = memoryStorage();
  const reasons: string[] = [];
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(204, null),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage, onSignedOut: (reason) => reasons.push(reason) });
  await client.signIn("owner@movera.se", "secret");
  await client.signOut();
  assert.equal(server.calls[1]!.url, "http://api.test/api/v1/admin/auth/sign-out");
  assert.equal(server.calls[1]!.headers.get("Authorization"), "Bearer access-1");
  assert.equal(client.state(), null);
  assert.equal(storage.map.has(LIVE_SESSION_KEY), false);
  assert.deepEqual(reasons, ["sign_out"]);
});

test("a stored session is restored from sessionStorage; a broken one is ignored", async () => {
  const storage = memoryStorage();
  storage.setItem(LIVE_SESSION_KEY, JSON.stringify({ accessToken: "a", refreshToken: "r", expiresAt: Date.now() + 600_000, admin: ADMIN }));
  const server = fakeServer([() => respond(204, null)]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage });
  assert.equal(client.admin()?.adminId, "A1");
  await client.json("/admin/fleets/F1/drivers/D1/remove", { method: "POST" });
  assert.equal(server.calls[0]!.headers.get("Authorization"), "Bearer a");
  assert.ok(server.calls[0]!.headers.get("Idempotency-Key"));

  const broken = memoryStorage();
  broken.setItem(LIVE_SESSION_KEY, "{not json");
  assert.equal(createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: broken }).admin(), null);
  const partial = memoryStorage();
  partial.setItem(LIVE_SESSION_KEY, JSON.stringify({ accessToken: "a" }));
  assert.equal(createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: partial }).admin(), null);
});

test("a document file comes back as a Blob with its media type, fetched with the bearer token", async () => {
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(200, "pdf-bytes", { "Content-Type": "application/pdf" }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: null });
  await client.signIn("owner@movera.se", "secret");
  const delays: number[] = [];
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) => (delays.push(ms ?? 0), realSetTimeout(fn, ms))) as typeof setTimeout;
  let file: Awaited<ReturnType<typeof client.blob>>;
  try {
    file = await client.blob("/admin/documents/DOC1/file");
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
  assert.ok(delays.includes(120_000), "file downloads (CSV exports, invoices, documents) keep a 2-minute limit");
  assert.equal(file.mediaType, "application/pdf");
  assert.ok(file.blob.size > 0);
  assert.equal(server.calls[1]!.headers.get("Authorization"), "Bearer access-1");
  assert.ok(!server.calls[1]!.url.includes("access-1"), "the token is never in the URL");
});

test("idleExpired follows idleTimeoutSeconds and falls back to 900 s", () => {
  assert.equal(idleExpired(0, 899_000, 900), false);
  assert.equal(idleExpired(0, 900_000, 900), true);
  assert.equal(idleExpired(0, 300_000, 300), true);
  assert.equal(idleExpired(0, 899_000, 0), false, "a missing timeout means the default");
  assert.equal(idleExpired(0, 900_000, Number.NaN), true);
});

test("resolveBase: a URL loses its trailing slash; same origin takes the page's origin when there is one", () => {
  assert.equal(resolveBase("http://api.test/"), "http://api.test");
  assert.equal(resolveBase(" https://api.movera.se "), "https://api.movera.se");
  assert.equal(resolveBase(""), typeof location === "undefined" ? "" : location.origin);
});

test("the setup link is checked, then the first password signs the admin in", async () => {
  const storage = memoryStorage();
  const server = fakeServer([
    () => respond(200, { email: "owner@movera.se", name: "Owner", expiresAt: "2026-10-29T08:00:00Z" }),
    () => respond(200, session("access-1", "refresh-1")),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage });
  assert.deepEqual(await client.checkSetupLink("t".repeat(32)), { email: "owner@movera.se", name: "Owner", expiresAt: "2026-10-29T08:00:00Z" });
  assert.equal((await client.setupPassword("t".repeat(32), "correct horse battery")).adminId, "A1");
  assert.equal(server.calls[0].url, "http://api.test/api/v1/admin/auth/setup-password/check");
  assert.deepEqual(server.calls[1].body, { setupToken: "t".repeat(32), password: "correct horse battery" });
  assert.equal(server.calls[1].headers.get("Authorization"), null);
  assert.equal(client.state()?.accessToken, "access-1");
  assert.ok(storage.map.has(LIVE_SESSION_KEY));
});

test("contract v0.16.1: updateMyLanguage PATCHes /admin/auth/me with a key, keeps the answer and tells the listeners", async () => {
  const storage = memoryStorage();
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(200, { ...ADMIN, language: "sv" }),
    () => respond(200, ADMIN),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage });
  await client.signIn("owner@movera.se", "secret");
  const seen: (string | undefined)[] = [];
  client.subscribe((state) => seen.push(state?.admin.language));
  const me = await client.updateMyLanguage("sv");
  assert.equal(me.language, "sv");
  assert.equal(server.calls[1]!.method, "PATCH");
  assert.equal(server.calls[1]!.url, "http://api.test/api/v1/admin/auth/me");
  assert.deepEqual(server.calls[1]!.body, { language: "sv" });
  assert.ok(server.calls[1]!.headers.get("Idempotency-Key"));
  assert.equal(JSON.parse(storage.map.get(LIVE_SESSION_KEY)!).admin.language, "sv", "kept for a reload");
  await client.updateMyLanguage(null);
  assert.deepEqual(server.calls[2]!.body, { language: null });
  assert.deepEqual(seen, ["sv", undefined]);
});

/* Page audit 2026-11-01: 401s after ~20 min on trips, drivers and config (the refresh / retry path). */

test("a 401 that arrives after another call refreshed is retried with the new token, without a second refresh", async () => {
  let releaseLate: (value: FetchResponse) => void = () => {};
  const late = new Promise<FetchResponse>((resolve) => { releaseLate = resolve; });
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(401, { code: "unauthenticated", message: "expired", requestId: "r1", retryable: false }),
    // The second call was sent with access-1 too; its 401 only comes back after the refresh below.
    () => late as unknown as FetchResponse,
    () => respond(200, session("access-2", "refresh-2")),
    () => respond(200, { items: [], nextCursor: null }),
    () => respond(200, { items: [1], nextCursor: null }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: null });
  await client.signIn("owner@movera.se", "secret");
  const first = client.json("/admin/drivers");
  const second = client.json<{ items: unknown[] }>("/admin/trips");
  await first;
  releaseLate(respond(401, { code: "unauthenticated", message: "expired", requestId: "r2", retryable: false }));
  assert.deepEqual((await second).items, [1]);
  assert.equal(server.calls.filter((call) => call.url.endsWith("/admin/auth/refresh")).length, 1, "one rotation only");
  assert.equal(server.calls.at(-1)!.headers.get("Authorization"), "Bearer access-2");
});

test("a refresh that fails for a passing reason (503) keeps the session; the next call refreshes again", async () => {
  const reasons: string[] = [];
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(401, { code: "unauthenticated", message: "expired", requestId: "r1", retryable: false }),
    () => respond(503, { code: "unavailable", message: "waking up", requestId: "r2", retryable: true }),
    () => respond(401, { code: "unauthenticated", message: "expired", requestId: "r3", retryable: false }),
    () => respond(200, session("access-2", "refresh-2")),
    () => respond(200, { items: [], nextCursor: null }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: null, onSignedOut: (reason) => reasons.push(reason) });
  await client.signIn("owner@movera.se", "secret");
  await assert.rejects(client.json("/admin/config/dispatch"));
  assert.equal(client.state()?.refreshToken, "refresh-1", "still signed in");
  assert.deepEqual(reasons, []);
  await client.json("/admin/config/dispatch");
  assert.equal(client.state()?.refreshToken, "refresh-2");
  assert.equal(server.calls.at(-1)!.headers.get("Authorization"), "Bearer access-2");
});

test("the token is refreshed shortly before it runs out, so the call never goes out with a dead token", async () => {
  let clock = 1_000_000;
  const server = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(200, session("access-2", "refresh-2")),
    () => respond(200, { items: [], nextCursor: null }),
  ]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage: null, now: () => clock });
  await client.signIn("owner@movera.se", "secret");
  clock += 890_000; // 900 s token, 10 s left
  await client.json("/admin/trips");
  assert.equal(server.calls[1]!.url, "http://api.test/api/v1/admin/auth/refresh");
  assert.equal(server.calls[2]!.headers.get("Authorization"), "Bearer access-2");
});

test("supervisor's NO on 2e842038: a money POST without a kept key never leaves the browser (reservations raise, offer with money, owed); with moneyPost it goes", async () => {
  const { moneyPost, forgetMoneyKeys } = await import("./moneyKey.ts");
  forgetMoneyKeys();
  const storage = memoryStorage();
  const server = fakeServer([() => respond(200, session("access-1", "refresh-1")), () => respond(200, { ok: true })]);
  const client = createLiveClient({ baseUrl: "http://api.test", fetchImpl: server.fetchImpl, storage });
  await client.signIn("owner@movera.se", "secret");
  for (const [path, body] of [
    ["/admin/trips/T1/driver-bonus", { amount: { amountMinor: 1000, currency: "SEK" } }],
    ["/admin/trips/T1/assign", { driverId: "D1", driverBonus: { amountMinor: 1000, currency: "SEK" } }],
    ["/admin/drivers/D1/paid-movera", { amount: { amountMinor: 1000, currency: "SEK" } }],
  ] as const) {
    await assert.rejects(client.post(path, body), /money/i, path);
    await assert.rejects(client.json(path, { method: "POST", body: JSON.stringify(body), idempotencyKey: "fresh-per-press" }), /money/i, path);
  }
  assert.equal(server.calls.length, 1, "only the sign-in went out");
  await client.post("/admin/trips/T1/assign", { driverId: "D1" }).catch(() => undefined);
  await moneyPost(client, "driver-bonus:T1", "/admin/trips/T1/driver-bonus", { amount: { amountMinor: 1000, currency: "SEK" } }).catch(() => undefined);
  assert.ok(server.calls.some((c) => c.url.endsWith("/admin/trips/T1/driver-bonus")), "moneyPost's kept key passes");
});

test("ORDER 28 step 1b: a money command goes only in the name of the admin who pressed it (a 401 or a refresh may come after another sign-in)", async () => {
  const other: AdminSession = { ...session("access-B", "refresh-B"), admin: { ...ADMIN, adminId: "A2" } };
  const keyOf = async () => {
    // The key the page's own money module makes (any other key is refused before the send).
    const { forgetMoneyKeys, moneyPost } = await import("./moneyKey.ts");
    forgetMoneyKeys();
    let key = "";
    await moneyPost({ post: async <T,>(_path: string, _body?: unknown, k?: string) => { key = k ?? ""; return {} as T; } }, "w", "/admin/riders/R1/wallet-credit", {});
    return key;
  };
  const noMore = (error: unknown) => error instanceof ApiError && error.status === 401;
  // 1. The 401 of the press comes back after the other admin signed in: it is not sent again with their token.
  const first = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(401, { code: "unauthenticated", message: "Unauthenticated", requestId: "r", retryable: false }),
    () => respond(200, {}),
  ]);
  const one = createLiveClient({ baseUrl: "http://api.test", fetchImpl: async (url, init) => { if (url.endsWith("/wallet-credit")) { const answer = await first.fetchImpl(url, init); one.adoptSession(other); return answer; } return first.fetchImpl(url, init); }, storage: memoryStorage() });
  await one.signIn("a", "b");
  await assert.rejects(one.post("/admin/riders/R1/wallet-credit", {}, await keyOf()), noMore);
  assert.equal(first.calls.filter((call) => call.url.endsWith("/wallet-credit")).length, 1);
  // 2. The token is renewed before the send, and the other admin signs in meanwhile: nothing is sent.
  let clock = 0;
  const second = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(200, other),
    () => respond(200, {}),
  ]);
  const two = createLiveClient({ baseUrl: "http://api.test", fetchImpl: second.fetchImpl, storage: memoryStorage(), now: () => clock });
  await two.signIn("a", "b");
  clock = 900_000;
  await assert.rejects(two.post("/admin/riders/R1/wallet-credit", {}, await keyOf()), noMore);
  assert.equal(second.calls.filter((call) => call.url.endsWith("/wallet-credit")).length, 0);
  // The same admin with a renewed token: sent again as before, the same key.
  const third = fakeServer([
    () => respond(200, session("access-1", "refresh-1")),
    () => respond(401, { code: "unauthenticated", message: "Unauthenticated", requestId: "r", retryable: false }),
    () => respond(200, session("access-2", "refresh-2")),
    () => respond(200, {}),
  ]);
  const three = createLiveClient({ baseUrl: "http://api.test", fetchImpl: third.fetchImpl, storage: memoryStorage() });
  await three.signIn("a", "b");
  const key = await keyOf();
  await three.post("/admin/riders/R1/wallet-credit", {}, key);
  const posts = third.calls.filter((call) => call.url.endsWith("/wallet-credit"));
  assert.deepEqual(posts.map((call) => [call.headers.get("Authorization"), call.headers.get("Idempotency-Key")]), [["Bearer access-1", key], ["Bearer access-2", key]]);
});

test("ORDER 28 step 2: the question what became of a request carries no key of its own and goes only in the name of the admin who asked", async () => {
  const path = "/admin/request-keys/settle";
  const other: AdminSession = { ...session("access-B", "refresh-B"), admin: { ...ADMIN, adminId: "A2" } };
  const expired = () => respond(401, { code: "unauthenticated", message: "Unauthenticated", requestId: "r", retryable: false });
  // Another admin signs in while it is on its way: not asked again with their token (they would be told "never ran").
  const first = fakeServer([() => respond(200, session("access-1", "refresh-1")), expired, () => respond(200, { outcome: "never_ran" })]);
  const one = createLiveClient({ baseUrl: "http://api.test", fetchImpl: async (url, init) => { const answer = await first.fetchImpl(url, init); if (url.endsWith(path)) one.adoptSession(other); return answer; }, storage: memoryStorage() });
  await one.signIn("a", "b");
  await assert.rejects(one.post(path, { key: "k", sentAgoMs: 1 }), (error: unknown) => error instanceof ApiError && error.status === 401);
  assert.equal(first.calls.filter((call) => call.url.endsWith(path)).length, 1);
  // The same admin with a renewed token: asked again, still without a key.
  const second = fakeServer([() => respond(200, session("access-1", "refresh-1")), expired, () => respond(200, session("access-2", "refresh-2")), () => respond(200, { outcome: "never_ran" })]);
  const two = createLiveClient({ baseUrl: "http://api.test", fetchImpl: second.fetchImpl, storage: memoryStorage() });
  await two.signIn("a", "b");
  assert.deepEqual(await two.post(path, { key: "k", sentAgoMs: 1 }), { outcome: "never_ran" });
  assert.deepEqual(second.calls.filter((call) => call.url.endsWith(path)).map((call) => call.headers.get("Idempotency-Key")), [null, null]);
});

// ---- ORDER 29: what was started under one sign-in ends with it.
const B: AdminSession = { ...session("access-B", "refresh-B"), admin: { ...ADMIN, adminId: "A2" } };
/** The client a page holds from the sign-in it was opened under. */
const pressed = (client: ReturnType<typeof createLiveClient>): ReturnType<typeof createLiveClient> => (client as { bound?: () => typeof client }).bound?.() ?? client;
/** A client whose calls wait until the test answers them. */
function slowServer(now: () => number = () => 0) {
  const calls: Array<{ url: string; method: string; token: string | null; answer: (response: ReturnType<typeof respond>) => void }> = [];
  const client = createLiveClient({ baseUrl: "http://api.test", now, storage: memoryStorage(), fetchImpl: (url, init) => new Promise((done) => { calls.push({ url: String(url), method: init?.method ?? "GET", token: new Headers(init?.headers).get("Authorization"), answer: done as never }); }) });
  client.adoptSession(session("access-1", "refresh-1"));
  return { client, calls, of: (part: string) => calls.filter((call) => call.url.endsWith(part)) };
}
const settle = () => new Promise((done) => setTimeout(done, 0));
const gone = (error: unknown) => error instanceof ApiError && error.status === 401;
/** It is refused as signed out; still on its way after a moment = it went on. */
const ends = (work: Promise<unknown>) => assert.rejects(Promise.race([work, new Promise((done) => setTimeout(done, 20))]), gone);
const SESSION_CHANGES: Array<[string, (client: ReturnType<typeof createLiveClient>) => void]> = [
  ["another admin signs in", (client) => { void client.signOut(); client.adoptSession(B); }],
  ["the same admin signs in again", (client) => { void client.signOut(); client.adoptSession(session("access-9", "refresh-9")); }],
  ["nobody signs in", (client) => { void client.signOut(); }],
];

for (const [name, change] of SESSION_CHANGES) test(`ORDER 29, ${name}: a command of the old sign-in that was not sent yet never goes, whatever it changes`, async () => {
  const { client, calls } = slowServer();
  const page = pressed(client);
  change(client);
  const before = calls.length;
  for (const go of [() => page.post("/admin/drivers/D1/status", {}), () => page.put("/admin/config/pricing", {}), () => page.patch("/admin/vehicles/V1", {}), () => page.del("/admin/dispatch/rules/1"), () => page.fetch("/admin/files", { method: "POST", body: "x" }), () => page.updateMyLanguage("sv")]) await ends(go());
  assert.equal(calls.length, before);
});

for (const [name, change] of SESSION_CHANGES) test(`ORDER 29, ${name}: a read on its way ends with its sign-in: its late answer is thrown away, so nothing goes on from it`, async () => {
  const { client, calls, of } = slowServer();
  const page = pressed(client);
  const flow = page.json("/admin/trips/T1").then(() => page.post("/admin/trips/T1/assign", {}));
  const blob = page.blob("/admin/documents/D1/file");
  await settle();
  change(client);
  for (const call of calls.filter((item) => item.method === "GET")) call.answer(respond(200, { tripId: "T1" }));
  await ends(flow);
  await ends(blob);
  assert.equal(of("/assign").length, 0);
});

for (const [name, change] of SESSION_CHANGES) test(`ORDER 29, ${name}: a late renewal of the old sign-in changes nothing, and the command that waited for it never goes`, async () => {
  let clock = 0;
  const { client, of } = slowServer(() => clock);
  const page = pressed(client);
  clock = 880_000;
  const command = page.post("/admin/drivers/D1/status", {});
  await settle();
  assert.equal(of("/auth/refresh").length, 1);
  change(client);
  const now = JSON.stringify(client.state());
  of("/auth/refresh")[0]!.answer(respond(200, session("access-2", "refresh-2")));
  await ends(command);
  assert.equal(JSON.stringify(client.state()), now);
  assert.equal(of("/drivers/D1/status").length, 0);
});

for (const [name, change] of SESSION_CHANGES) test(`ORDER 29, ${name}: a late answer about the old admin's own record or language is not written into the sign-in of now`, async () => {
  const { client, of } = slowServer();
  const page = pressed(client);
  const work = [page.me(), page.updateMyLanguage("sv")];
  const ended = work.map((item) => ends(item));
  await settle();
  assert.equal(of("/auth/me").length, 2);
  change(client);
  const now = JSON.stringify(client.state());
  for (const call of of("/auth/me")) call.answer(respond(200, { ...ADMIN, language: "sv" }));
  await Promise.allSettled(ended);
  assert.equal(JSON.stringify(client.state()), now);
  await Promise.all(ended);
});

test("ORDER 29: the next admin's own renewal does not wait for the old one, and a refused old one does not sign them out", async () => {
  let clock = 0;
  const { client, of } = slowServer(() => clock);
  const first = pressed(client);
  clock = 880_000;
  const late = first.post("/admin/drivers/D1/status", {});
  await settle();
  void client.signOut();
  client.adoptSession(B);
  clock = 1_760_000;
  const own = pressed(client).post("/admin/drivers/D2/status", {});
  await settle();
  assert.equal(of("/auth/refresh").length, 2);
  of("/auth/refresh")[0]!.answer(respond(401, { code: "unauthenticated", message: "Unauthenticated", requestId: "r", retryable: false }));
  await ends(late);
  assert.equal(client.admin()!.adminId, "A2");
  of("/auth/refresh")[1]!.answer(respond(200, { ...B, accessToken: "access-B2", refreshToken: "refresh-B2" }));
  await settle();
  assert.deepEqual(of("/drivers/D2/status").map((call) => call.token), ["Bearer access-B2"]);
  of("/drivers/D2/status")[0]!.answer(respond(200, { ok: true }));
  assert.deepEqual(await own, { ok: true });
});

test("ORDER 29: a command that gets a 401 after another sign-in is not sent again with that one's token, and the same read is not shared", async () => {
  const { client, of } = slowServer();
  const first = pressed(client);
  const command = first.post("/admin/drivers/D1/status", {});
  const list = first.json("/admin/trips");
  await settle();
  void client.signOut();
  client.adoptSession(B);
  of("/drivers/D1/status")[0]!.answer(respond(401, { code: "unauthenticated", message: "Unauthenticated", requestId: "r", retryable: false }));
  await ends(command);
  assert.equal(of("/drivers/D1/status").length, 1);
  const own = pressed(client).json("/admin/trips");
  await settle();
  assert.deepEqual(of("/admin/trips").map((call) => call.token), ["Bearer access-1", "Bearer access-B"]);
  of("/admin/trips")[0]!.answer(respond(200, { items: ["first admin's"] }));
  of("/admin/trips")[1]!.answer(respond(200, { items: ["own"] }));
  await ends(list);
  assert.deepEqual(await own, { items: ["own"] });
});

test("ORDER 29: a command that was answered after its sign-in ended says so once: the kept money request ends, nothing of the answer is handed on", async () => {
  const { client, of } = slowServer();
  const { forgetMoneyKeys, heldMoneyRequests, moneyOpen, moneyPost } = await import("./moneyKey.ts");
  forgetMoneyKeys();
  const path = "/admin/riders/R1/wallet-credit";
  const press = moneyPost(pressed(client), "", path, { amount: { amountMinor: 1, currency: "SEK" } });
  await settle();
  void client.signOut();
  client.adoptSession(B);
  of("/wallet-credit")[0]!.answer(respond(200, { riderId: "R1" }));
  await ends(press);
  client.adoptSession(session("access-9", "refresh-9"));
  assert.equal(moneyOpen(path, {}), false);
  assert.deepEqual(heldMoneyRequests(), []);
});

test("ORDER 29: the same sign-in goes on over a renewal: one bound client, the same commands as before", async () => {
  const { client, of } = slowServer();
  const page = pressed(client);
  const renewal = client.refresh();
  await settle();
  of("/auth/refresh")[0]!.answer(respond(200, session("access-2", "refresh-2")));
  assert.equal(await renewal, true);
  assert.equal(pressed(client), page);
  const command = page.post("/admin/drivers/D1/status", {});
  await settle();
  assert.deepEqual(of("/drivers/D1/status").map((call) => call.token), ["Bearer access-2"]);
  of("/drivers/D1/status")[0]!.answer(respond(200, { ok: true }));
  assert.deepEqual(await command, { ok: true });
});

test("ORDER 29: a money press that reaches its send after the sign-in changed leaves nothing kept for the next admin", async () => {
  const { client, of } = slowServer();
  const { forgetMoneyKeys, moneyOpen, moneyPost } = await import("./moneyKey.ts");
  forgetMoneyKeys();
  const path = "/admin/riders/R1/wallet-credit";
  const page = pressed(client);
  void client.signOut();
  client.adoptSession(B);
  await ends(moneyPost(page, "", path, { amount: { amountMinor: 1, currency: "SEK" } }));
  assert.equal(of("/wallet-credit").length, 0);
  assert.equal(moneyOpen(path, {}), false);
});

test("ORDER 29b: the page's api stops listening with its client: signing in and out does not pile up listeners", async () => {
  const { createLiveAdminApi } = await import("./liveAdminApi.ts");
  const { client, of } = slowServer();
  let listening = 0;
  /** As LiveAdminApiProvider: a new api for the client of every sign-in. */
  const open = () => {
    const page = pressed(client);
    createLiveAdminApi({ ...page, subscribe: (listener) => { listening += 1; const stop = page.subscribe(listener); return () => { listening -= 1; stop(); }; } } as typeof client);
  };
  open();
  for (let round = 0; round < 5; round += 1) {
    void client.signOut();
    open();
    assert.equal(listening, 1, `signed out, round ${round}`);
    client.adoptSession(round % 2 ? B : session(`access-${round}`, `refresh-${round}`));
    open();
    assert.equal(listening, 1, `signed in, round ${round}`);
  }
  // A renewal of the same sign-in ends nothing.
  const renewal = client.refresh();
  await settle();
  of("/auth/refresh")[0]!.answer(respond(200, { ...session("access-10", "refresh-10"), admin: client.admin()! }));
  assert.equal(await renewal, true);
  assert.equal(listening, 1);
});
