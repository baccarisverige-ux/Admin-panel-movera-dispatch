import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CARD_ON_QUESTION } from "../dispatch/cardPayments.ts";
import type { ConfigHttp, Doc } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Fable 2 follow-up A (contract.json#cardPayments.zoneSwitch): Card & Apple Pay is the zone's, written to the rider AND
 * the driver document together, and turning it ON asks the switch's question. Before:
 * - "Go back to Standard" on Dispatch gave the zone the Standard's card ON without asking;
 * - "Copy to all zones" wrote the source zone's card value into every zone's DRIVER document only (no question, and
 *   the rider document kept its own value, so the two disagreed).
 */

const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
type Row = { version: number; liveVersion: number; usesStandard?: boolean; document: Doc };
type Call = { method: string; path: string; body?: unknown };

function fakeServer(rows: Record<string, Row>) {
  const calls: Call[] = [];
  const keyOf = (path: string) => {
    const url = new URL(`http://x${path}`);
    return `${url.pathname.split("/")[3]}:${url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`}`;
  };
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push({ method: "GET", path });
      const found = rows[keyOf(path)];
      if (!found) throw Object.assign(new Error("not found"), { status: 404 });
      // E1: Go back to Standard reads the published documents (History, limit 1): here the live document = the row's.
      if (new URL(`http://x${path}`).pathname.endsWith("/history")) return { items: found.liveVersion > 0 ? [{ version: found.liveVersion, publishedAt: "2026-12-14T10:00:00Z", action: "publish", document: structuredClone(found.document) }] : [] } as T;
      return structuredClone(found) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "PUT", path, body });
      return { version: (body as { expectedVersion?: number }).expectedVersion ?? 0 + 1 } as T;
    },
    post: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "POST", path, body });
      return { version: 9 } as T;
    },
  };
  return { http, calls };
}

const ON = { on: true, holdPercent: 25 };
const OFF = { on: false, holdPercent: 20 };
const app = (name: "rider_app_config" | "driver_app_config", zoneId: string, extra: Doc = {}): Doc => ({ ...sample(name), zoneId, ...extra });

/** Replaces the browser's confirm for one call; returns what was asked. */
async function withConfirm<T>(answer: boolean, run: () => Promise<T>): Promise<{ asked: string[]; out: PromiseSettledResult<T> }> {
  const asked: string[] = [];
  const was = (globalThis as { confirm?: unknown }).confirm;
  (globalThis as { confirm?: unknown }).confirm = (text: string) => { asked.push(text); return answer; };
  try {
    const [out] = await Promise.allSettled([run()]);
    return { asked, out: out! };
  } finally {
    (globalThis as { confirm?: unknown }).confirm = was;
  }
}

function standardServer(standardCard: Doc) {
  return fakeServer({
    "dispatch:Z002": { version: 4, liveVersion: 3, usesStandard: false, document: sample("dispatch_document") },
    "rider_app_config:Z002": { version: 4, liveVersion: 3, usesStandard: false, document: app("rider_app_config", "Z002", { cardPayments: OFF }) },
    "driver_app_config:Z002": { version: 4, liveVersion: 3, usesStandard: false, document: app("driver_app_config", "Z002", { cardPayments: OFF }) },
    "rider_app_config:standard-SE": { version: 2, liveVersion: 2, document: app("rider_app_config", "", { cardPayments: standardCard }) },
    "driver_app_config:standard-SE": { version: 2, liveVersion: 2, document: app("driver_app_config", "", { cardPayments: standardCard }) },
  });
}
const DOCS = { docs: ["dispatch", "driver_app_config", "rider_app_config"] };
const useStandardPosts = (calls: Call[]) => calls.filter((call) => call.method === "POST" && call.path.endsWith("/use-standard")).map((call) => call.path);

test("A: Go back to Standard that turns card ON in the zone asks the card question; No = nothing is changed", async () => {
  const server = standardServer(ON);
  const settings = createLiveSettings(server.http, () => "2026-12-15T10:00:00Z");
  const { asked, out } = await withConfirm(false, async () => settings.command("admin.config.useStandard", { targetId: "Z002", value: DOCS }));
  assert.deepEqual(asked, [CARD_ON_QUESTION], "one question, the Card & Apple Pay switch's own");
  assert.equal(out.status, "rejected", "declined: the command is not done");
  assert.deepEqual(useStandardPosts(server.calls), [], "no document went back to the Standard");
});

test("A: Go back to Standard with card ON answered Yes moves all three documents together", async () => {
  const server = standardServer(ON);
  const settings = createLiveSettings(server.http, () => "2026-12-15T10:00:00Z");
  const { asked, out } = await withConfirm(true, async () => settings.command("admin.config.useStandard", { targetId: "Z002", value: DOCS }));
  assert.equal(asked.length, 1);
  assert.equal(out.status, "fulfilled");
  assert.deepEqual(useStandardPosts(server.calls), ["/admin/config/dispatch/use-standard", "/admin/config/driver_app_config/use-standard", "/admin/config/rider_app_config/use-standard"]);
});

test("A: Go back to Standard that does not turn card ON asks nothing", async () => {
  const server = standardServer(OFF);
  const settings = createLiveSettings(server.http, () => "2026-12-15T10:00:00Z");
  const { asked, out } = await withConfirm(false, async () => settings.command("admin.config.useStandard", { targetId: "Z002", value: DOCS }));
  assert.deepEqual(asked, []);
  assert.equal(out.status, "fulfilled");
  assert.equal(useStandardPosts(server.calls).length, 3);
});

test("A: Copy to all zones never writes the source's card into a DRIVER document: each zone's driver value = its riders' value", async () => {
  const server = fakeServer({
    // L-COPY-ALL-ZONES: the copy also reads each zone's Dispatch rules.
    "dispatch:Z001": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z001" } },
    "dispatch:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z002" } },
    "dispatch:Z003": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z003" } },
    "driver_app_config:standard-SE": { version: 2, liveVersion: 2, document: app("driver_app_config", "", { cardPayments: { on: false, holdPercent: 30 } }) },
    "driver_app_config:Z001": { version: 3, liveVersion: 2, usesStandard: false, document: app("driver_app_config", "Z001", { cardPayments: ON, offers: { source: true } }) },
    "rider_app_config:Z001": { version: 3, liveVersion: 2, usesStandard: false, document: app("rider_app_config", "Z001", { cardPayments: ON, busyLabel: { source: true } }) },
    "driver_app_config:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: app("driver_app_config", "Z002", { cardPayments: OFF }) },
    "rider_app_config:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: app("rider_app_config", "Z002", { cardPayments: OFF }) },
    "driver_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: app("driver_app_config", "", { cardPayments: { on: false, holdPercent: 30 } }) },
    "rider_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: app("rider_app_config", "", { cardPayments: { on: false, holdPercent: 30 } }) },
    "rider_app_config:standard-SE": { version: 2, liveVersion: 2, document: app("rider_app_config", "", { cardPayments: { on: false, holdPercent: 30 } }) },
  });
  const settings = createLiveSettings(server.http, () => "2026-12-15T10:00:00Z");
  const { asked, out } = await withConfirm(false, async () => settings.command("admin.config.copyAppToZones", { targetId: "Z001" }));
  assert.equal(out.status, "fulfilled");
  assert.deepEqual(asked, [], "the copy turns card on nowhere, so nothing to ask");
  const puts = server.calls.filter((call) => call.method === "PUT").map((call) => ({ path: call.path, ...(call.body as { zoneId: string; document: Doc }) }));
  const written = (doc: string, zoneId: string) => puts.find((put) => put.path === `/admin/config/${doc}` && put.zoneId === zoneId)!;
  const z2 = written("driver_app_config", "Z002");
  const z3 = written("driver_app_config", "Z003");
  // L-COPY-ALL-ZONES: the riders' documents are written too, never with the source's card.
  assert.deepEqual(written("rider_app_config", "Z002").document["cardPayments"], OFF, "Z002's riders keep card off");
  assert.deepEqual(written("rider_app_config", "Z003").document["cardPayments"], { on: false, holdPercent: 30 }, "Z003's riders keep the value they are served");
  assert.deepEqual(z2.document["offers"], { source: true }, "the other driver settings are copied");
  assert.deepEqual(z2.document["cardPayments"], OFF, "Z002 keeps card off, as its riders' document");
  assert.deepEqual(z3.document["cardPayments"], { on: false, holdPercent: 30 }, "Z003 (on the Standard) = the value its riders get");
});
