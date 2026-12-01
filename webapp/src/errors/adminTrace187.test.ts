import assert from "node:assert/strict";
import test from "node:test";
import { AdminTrace, BUFFER_SIZE, errorType, routeTemplate, scrubFields, unsafe } from "./adminTrace.ts";

/**
 * Contract v0.18.193 (contract.json#diagnosticTrace.admin_panel; owner 2026-11-29 "add log for admin itself! Make it
 * clear separation for each app and admin panel"): the admin panel's own bug log — scrubber, buffer, the error triggers
 * (window error, unhandled rejection, render error, failed admin action), the rate limit, the per-person and global
 * switches and the outbox. Rule 36: fails on main — there is no adminTrace.ts.
 */
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

test("scrubber: no e-mail, phone, coordinate or free text; routes become templates", () => {
  assert.deepEqual(scrubFields({ type: "Anna Svensson", route: "/drivers/drv_8f2c1a99?x=1", status: 500, name: "Anna", kind: "anna@x.se", state: "+46 70 174 06 08", ms: 46701740608 }), {
    route: "/drivers/:id",
    status: 500,
  });
  assert.equal(routeTemplate("https://api.x/api/v1/admin/trips/T123456/notes"), "/api/v1/admin/trips/:id/notes");
  assert.equal(unsafe("59.329323"), true);
  assert.equal(errorType(new TypeError("riderName Anna is undefined")), "TypeError");
  assert.equal(errorType("a string with anna@x.se"), "string");
});

test("buffer keeps the last 300 and survives a reload (storage)", () => {
  const store = memory();
  const a = new AdminTrace(() => 0, () => 0, store);
  for (let i = 0; i < BUFFER_SIZE + 5; i++) a.screen(`/r${i}`);
  assert.equal(a.events.length, BUFFER_SIZE);
  const b = new AdminTrace(() => 0, () => 0, store);
  assert.equal(b.events.length, BUFFER_SIZE);
  assert.equal(b.events.at(-1)!.f!["route"], "/r304");
});

test("a render error sends the trace as app admin, reason error, with only the error type", async () => {
  const sent: Record<string, unknown>[] = [];
  const a = new AdminTrace(() => 1_000_000, () => 0, memory());
  a.sender = async (b) => void sent.push(b);
  a.action("admin.dispatch.edit");
  a.error("render_error", new TypeError("Cannot read riderName of Anna"));
  await a.flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!["app"], "admin");
  assert.equal(sent[0]!["reason"], "error");
  assert.equal(sent[0]!["detail"], "render_error");
  assert.ok(!JSON.stringify(sent[0]).includes("Anna"));
  const events = sent[0]!["events"] as { a: string; n: string; f?: Record<string, unknown> }[];
  assert.deepEqual(events.map((e) => `${e.a}.${e.n}`), ["action.tap", "error.render_error"]);
});

test("a failed admin action is an api_error (route template + status); a failed read and a 401 are not", async () => {
  const sent: Record<string, unknown>[] = [];
  let now = 0;
  const a = new AdminTrace(() => now, () => 0, memory());
  a.sender = async (b) => void sent.push(b);
  a.net("GET", "/api/v1/admin/trips", 503, 40);
  a.net("PUT", "/api/v1/admin/drivers/drv_8f2c1a99/note", 401, 10);
  assert.equal(sent.length, 0);
  a.net("PUT", "/api/v1/admin/drivers/drv_8f2c1a99/note", 500, 10);
  await a.flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!["detail"], "api_error");
  const last = (sent[0]!["events"] as { a: string; n: string; f: Record<string, unknown> }[]).at(-1)!;
  assert.deepEqual(last, { t: new Date(0).toISOString(), m: 0, a: "error", n: "api_error", f: { method: "PUT", route: "/api/v1/admin/drivers/:id/note", status: 500 } });
  // Its own telemetry calls are never traced (no loop).
  now = 120_000;
  a.net("POST", "/api/v1/telemetry/traces", 500, 5);
  assert.equal(sent.length, 1);
});

test("limits: 1 per 60 s (an error skips once), 20 per hour; global switch off sends nothing", async () => {
  let now = 0;
  const sent: unknown[] = [];
  const a = new AdminTrace(() => now, () => 0, memory());
  a.sender = async (b) => void sent.push(b);
  for (let i = 0; i < 3; i++) await a.send("error");
  assert.equal(sent.length, 2);
  for (let i = 0; i < 30; i++) {
    now += 61_000;
    await a.send("error");
  }
  assert.equal(sent.length, 20);
  const off = new AdminTrace(() => 0, () => 0, memory());
  off.sender = async (b) => void sent.push(b);
  off.applySwitch({ enabled: false, on: false, until: null, everyMinutes: 10 });
  assert.equal(await off.send("error"), false);
});

test("per-person switch on: a hidden tab sends; off: it does not; a failed send stays in the outbox", async () => {
  const sent: unknown[] = [];
  const a = new AdminTrace(() => Date.UTC(2026, 10, 29, 10), () => 0, memory());
  a.sender = async () => {
    throw new Error("offline");
  };
  a.applySwitch({ enabled: true, on: true, until: "2026-11-30T10:00:00Z", everyMinutes: 10 });
  a.hidden();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(a.outbox.length, 1);
  a.sender = async (b) => void sent.push(b);
  await a.flush();
  assert.equal(sent.length, 1);
  assert.equal(a.outbox.length, 0);
  a.applySwitch({ enabled: true, on: false, until: null, everyMinutes: 10 });
  const b = new AdminTrace(() => 0, () => 0, memory());
  b.sender = async (x) => void sent.push(x);
  b.hidden();
  assert.equal(sent.length, 1);
});
