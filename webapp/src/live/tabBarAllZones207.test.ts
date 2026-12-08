import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { allTabBarScopes, setTabBarAllZones } from "./tabBarAllZones.ts";
import { OWNED, patchChanged, type ConfigHttp, type Doc } from "./configDocs.ts";

/**
 * Owner 2026-12-07 "On all zone" (v0.18.207): Turn off / Turn on in all zones writes tabBar.nativeIos to every country
 * standard and every zone with its own rider document via save + publish, the reason as the publish note, and names
 * every scope it could not change.
 */
type Store = Record<string, { draft: { version: number; liveVersion: number; usesStandard?: boolean; document: Doc } | null; live?: Doc | null; fail?: boolean }>;
function fake(store: Store) {
  const published: { id: string; note?: string; document: Doc }[] = [];
  const idOf = (path: string) => decodeURIComponent((/(?:zoneId|country)=([^&]+)/.exec(path) ?? [])[1] ?? "");
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      const q = idOf(path);
      const id = path.includes("country=") ? `standard-${q}` : q;
      const row = store[id];
      if (path.includes("/history")) return { items: row?.live ? [{ document: row.live }] : [] } as T;
      if (!row?.draft) throw Object.assign(new Error("not found"), { status: 404, reason: "config_not_found" });
      return row.draft as T;
    },
    put: async <T,>(_p: string, body: unknown) => {
      const b = body as { zoneId?: string; country?: string; document: Doc };
      const id = b.zoneId ?? `standard-${b.country}`;
      if (store[id]?.fail) throw new Error("server said no");
      (published as unknown[]).push({ id, document: b.document });
      return { version: 9 } as T;
    },
    post: async <T,>(_p: string, body: unknown) => {
      published[published.length - 1]!.note = (body as { note?: string }).note;
      return { version: 9 } as T;
    },
  };
  return { http, published };
}
const doc = (nativeIos?: boolean, extra: Doc = {}): Doc => ({ zoneId: "x", ...(nativeIos === undefined ? {} : { tabBar: { nativeIos } }), ...extra });

test("every country standard and every zone are in the scope list, standards first", () => {
  const scopes = allTabBarScopes();
  assert.ok(scopes.includes("standard-SE") && scopes.includes("standard-FR") && scopes.includes("standard-TN"));
  assert.ok(scopes.indexOf("standard-SE") < scopes.indexOf(scopes.find((s) => !s.startsWith("standard-"))!));
});

test("turn off: writes standards and own zones, skips standard followers, names failures, note carries the reason", async () => {
  const { http, published } = fake({
    "standard-SE": { draft: { version: 2, liveVersion: 1, document: doc(true) }, live: doc(true) },
    "standard-FR": { draft: null },
    "standard-TN": { draft: { version: 4, liveVersion: 3, document: doc(true, { busyLabel: { on: false } }) }, live: doc(true) },
    Z1: { draft: { version: 3, liveVersion: 2, document: doc(true) }, live: doc(true) },
    Z2: { draft: { version: 1, liveVersion: 0, usesStandard: true, document: doc(true) } },
    Z3: { draft: { version: 3, liveVersion: 2, document: doc(true, { busyLabel: { on: false } }) }, live: doc(true) },
    Z4: { draft: { version: 3, liveVersion: 2, document: doc(false) }, live: doc(false) },
    Z5: { draft: { version: 3, liveVersion: 2, document: doc(true) }, live: doc(true), fail: true },
  });
  const r = await setTabBarAllZones(http, false, "TestFlight 80 bar broken", ["standard-SE", "standard-FR", "standard-TN", "Z1", "Z2", "Z3", "Z4", "Z5"]);
  assert.deepEqual(r.changed, ["standard-SE", "Z1"]);
  assert.deepEqual(r.unchanged, ["Z4"]);
  assert.deepEqual(r.followsStandard, ["Z2"]);
  assert.deepEqual(r.failed.map((f) => f.id), ["standard-FR", "standard-TN", "Z3", "Z5"]);
  assert.match(r.failed[1]!.why, /unpublished changes \(busyLabel\)/, "a country standard with other unpublished changes is skipped too");
  assert.match(r.failed[2]!.why, /unpublished changes \(busyLabel\)/);
  assert.equal(r.failed[3]!.why, "server said no");
  for (const p of published.filter((x) => x.id !== "Z5")) {
    assert.deepEqual(p.document["tabBar"], { nativeIos: false });
    assert.equal(p.note, "All zones: Native iOS tab bar (iOS 26) off. Reason: TestFlight 80 bar broken");
  }
});

test("turn on writes true; the card has both buttons, a dialog and a required reason", async () => {
  const { http, published } = fake({ Z1: { draft: { version: 3, liveVersion: 2, document: doc(false) }, live: doc(false) } });
  const r = await setTabBarAllZones(http, true, "fixed", ["Z1"]);
  assert.deepEqual(r.changed, ["Z1"]);
  assert.deepEqual(published[0]!.document["tabBar"], { nativeIos: true });
  const ui = readFileSync(new URL("../dispatch/TabBarAllZones.tsx", import.meta.url), "utf8");
  for (const k of ['tr("Turn off in all zones")', 'tr("Turn on in all zones")', "<Modal", "disabled={busy || !reason.trim()}", 'tr("{0} zones changed."', 'tr("Not changed, still OFF:")', 'tr("Not changed, still ON:")', "result.r.changed.map(scopeName)", 'tr("Reload the page")']) assert.ok(ui.includes(k), k);
  assert.ok(readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8").includes("<TabBarAllZones disabled={disabled} />"));
});

test("the standard's published document is read with history?country= (contract tabBarSwitch.allZones)", async () => {
  const asked: string[] = [];
  const http: ConfigHttp = {
    json: async <T,>(path: string) => { asked.push(path); return (path.includes("/history") ? { items: [{ document: doc(false) }] } : { version: 2, liveVersion: 1, document: doc(false) }) as T; },
    put: async <T,>() => ({ version: 3 }) as T,
    post: async <T,>() => ({ version: 3 }) as T,
  };
  const r = await setTabBarAllZones(http, false, "x", ["standard-SE"]);
  assert.ok(asked.includes("/admin/config/rider_app_config/history?country=SE&limit=1"), asked.join(" | "));
  assert.deepEqual(r.unchanged, ["standard-SE"]);
});

test("a stale Dispatch page never sends tabBar back on a normal publish (only the keys it changed are written)", () => {
  // The server is already OFF (all-zones action); the page was opened before it and still holds ON.
  const server: Doc = { zoneId: "Z1", tabBar: { nativeIos: false }, busyLabel: { on: true } };
  const before: Doc = { zoneId: "Z1", tabBar: { nativeIos: true }, busyLabel: { on: true } };
  const after: Doc = { zoneId: "Z1", tabBar: { nativeIos: true }, busyLabel: { on: false } };
  const sent = patchChanged(server, before, after, OWNED.dispatch.rider);
  assert.deepEqual(sent["tabBar"], { nativeIos: false }, "tabBar stays the server's");
  assert.deepEqual(sent["busyLabel"], { on: false }, "the admin's own change is written");
});

test("a scope with a draft but nothing ever published is a failure, not published (Fable review)", async () => {
  const { http, published } = fake({
    "standard-SE": { draft: { version: 1, liveVersion: 0, document: doc(true, { busyLabel: { on: false } }) }, live: null },
    Z1: { draft: { version: 1, liveVersion: 0, document: doc(true) } },
  });
  const r = await setTabBarAllZones(http, false, "x", ["standard-SE", "Z1"]);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(r.failed, [
    { id: "standard-SE", why: "never published: publish it first" },
    { id: "Z1", why: "never published: publish it first" },
  ]);
  assert.equal(published.length, 0);
});

test("the contract sentence matches the screen: a Reload button, no automatic reload (Fable review)", () => {
  const c = readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8");
  assert.ok(c.includes("the Dispatch page offers a Reload button"));
  assert.ok(!c.includes("the Dispatch page reloads its documents"));
  assert.ok(c.includes("never published, publish it first"));
});
