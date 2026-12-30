import { test } from "node:test";
import assert from "node:assert/strict";
import { HEARTBEAT_MS, RETRY_MS, callOutcome, createServerReach, healthAnswered, probeHealth, type ReachClock } from "./serverReach.ts";
import { apiFetch, setReachReporter, type FetchLike } from "../api/httpClient.ts";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

/**
 * Owner 2026-12-29 ("Only maybe the admin panel." then "Okay, do it."): when the admin cannot reach the server, a red
 * banner says so on every admin page and goes away by itself when the server answers again. Drivers and riders never
 * see it. Before this job the admin had no such banner: each screen only showed its own failed call.
 */

/** A hand-driven clock: `advance(ms)` runs every timer that is due, in order. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: ReachClock = {
    set: (fn, ms) => { const id = next++; timers.set(id, { at: now + ms, fn }); return id; },
    clear: (handle) => { timers.delete(handle as number); },
  };
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  async function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
      await flush();
    }
    now = end;
    await flush();
  }
  return { clock, advance, flush, pending: () => timers.size };
}

test("one missed check shows nothing; the second miss in a row (RETRY_MS later) shows the banner", async () => {
  const { clock, advance } = fakeClock();
  let answering = false;
  let probes = 0;
  const reach = createServerReach(async () => { probes += 1; return answering; }, clock);
  reach.start();
  assert.equal(reach.down(), false);
  await advance(HEARTBEAT_MS);
  assert.equal(probes, 1);
  assert.equal(reach.down(), false, "a single miss can be a blip");
  await advance(RETRY_MS);
  assert.equal(probes, 2);
  assert.equal(reach.down(), true);
  answering = true;
  await advance(RETRY_MS);
  assert.equal(reach.down(), false, "the first good answer hides it");
  reach.stop();
});

test("a call that gets no answer checks the server at once, without waiting for the heartbeat", async () => {
  const { clock, advance, flush } = fakeClock();
  let probes = 0;
  const reach = createServerReach(async () => { probes += 1; return false; }, clock);
  reach.start();
  reach.report("no_answer");
  await flush();
  assert.equal(probes, 1);
  reach.report("no_answer");
  await flush();
  assert.equal(probes, 1, "no second check while the retry is already planned");
  await advance(RETRY_MS);
  assert.equal(reach.down(), true);
  reach.stop();
});

test("the banner goes away at once when any call is answered", async () => {
  const { clock, advance, flush } = fakeClock();
  const seen: boolean[] = [];
  const reach = createServerReach(async () => false, clock);
  const off = reach.subscribe(() => seen.push(reach.down()));
  reach.start();
  reach.report("no_answer");
  await flush();
  await advance(RETRY_MS);
  assert.equal(reach.down(), true);
  reach.report("answered");
  assert.equal(reach.down(), false);
  assert.deepEqual(seen, [true, false]);
  off();
  reach.stop();
});

test("stop() ends every timer", async () => {
  const { clock, pending } = fakeClock();
  const reach = createServerReach(async () => true, clock);
  reach.start();
  assert.equal(pending(), 1);
  reach.stop();
  assert.equal(pending(), 0);
});

test("health answer: any HTTP answer counts, except a gateway error or a server without its database", () => {
  assert.equal(healthAnswered(200, { status: "ok", database: "ok" }), true);
  assert.equal(healthAnswered(200, { status: "ok", database: "busy" }), true, "busy still serves requests (contract.json#health)");
  assert.equal(healthAnswered(200, { status: "ok" }), true);
  assert.equal(healthAnswered(404, null), true, "the server answered");
  assert.equal(healthAnswered(200, { status: "ok", database: "unavailable" }), false);
  for (const status of [502, 503, 504]) assert.equal(healthAnswered(status, null), false, String(status));
});

test("probeHealth: GET <base>/healthz; a network error or no answer in time is a miss", async () => {
  const asked: string[] = [];
  const ok: typeof fetch = async (input) => { asked.push(String(input)); return new Response(JSON.stringify({ status: "ok", database: "ok" }), { status: 200 }); };
  assert.equal(await probeHealth("https://api.example/", ok), true);
  assert.deepEqual(asked, ["https://api.example/healthz"]);
  assert.equal(await probeHealth("https://api.example", async () => { throw new TypeError("Failed to fetch"); }), false);
  assert.equal(await probeHealth("https://api.example", (_input, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))), 20), false);
});

test("a call's outcome: no answer (0) and gateway errors (502/503/504) ask for a check; any other status is an answer", () => {
  for (const status of [0, 502, 503, 504]) assert.equal(callOutcome(status), "no_answer", String(status));
  for (const status of [200, 204, 400, 401, 403, 404, 409, 429, 500]) assert.equal(callOutcome(status), "answered", String(status));
});

test("apiFetch tells the reach monitor what happened; a call the page itself cancelled tells it nothing", async () => {
  const seen: string[] = [];
  setReachReporter((outcome) => seen.push(outcome));
  try {
    const answer = (status: number): FetchLike => async () => ({ ok: status < 400, status, json: async () => ({}) });
    await apiFetch("https://api.example", "/x", {}, answer(200));
    await apiFetch("https://api.example", "/x", {}, answer(503)).catch(() => undefined);
    await apiFetch("https://api.example", "/x", {}, answer(404)).catch(() => undefined);
    await apiFetch("https://api.example", "/x", {}, async () => { throw new TypeError("Failed to fetch"); }).catch(() => undefined);
    const controller = new AbortController();
    controller.abort();
    await apiFetch("https://api.example", "/x", { signal: controller.signal }, async () => { throw new DOMException("aborted", "AbortError"); }).catch(() => undefined);
    assert.deepEqual(seen, ["answered", "no_answer", "answered", "no_answer"]);
  } finally {
    setReachReporter(null);
  }
});

test("the banner text is in the admin's three languages", () => {
  const key = "The server is not answering. Changes may not be saved until it answers again.";
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("en");
    assert.equal(tr(key), key);
    setLanguage("sv");
    assert.equal(tr(key), "Servern svarar inte. Ändringar kanske inte sparas förrän den svarar igen.");
    setLanguage("fr");
    assert.equal(tr(key), "Le serveur ne répond pas. Les modifications risquent de ne pas être enregistrées tant qu’il ne répond pas.");
  } finally {
    setLanguage("en");
  }
});
