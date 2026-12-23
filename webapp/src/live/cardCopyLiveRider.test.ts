import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ConfigHttp, Doc } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Fable 2 follow-up item 3 (contract.json#cardPayments.zoneSwitch): "Copy to all zones" gives each target zone's DRIVER
 * document the Card & Apple Pay value its riders are SERVED: the zone's LIVE (published) rider document, or, for a zone
 * on the Standard, the Standard's live rider document. Never a draft (an unpublished draft is what nobody gets).
 * ANY read that fails (the zone's row, its History, the Standard's History) skips the zone and names it to the admin;
 * the Standard's value is never used in its place.
 */

const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
/** One scope's row: the draft the server holds and its live (published) document; `fail` = the row read fails, `historyFails` = History fails. */
type Row = { version: number; liveVersion: number; usesStandard?: boolean; document: Doc; live?: Doc | null; fail?: boolean; historyFails?: boolean };
type Call = { method: string; path: string; body?: unknown };

function fakeServer(rows: Record<string, Row>) {
  const calls: Call[] = [];
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push({ method: "GET", path });
      const url = new URL(`http://x${path}`);
      const scope = url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`;
      const row = rows[`${url.pathname.split("/")[3]}:${scope}`];
      const history = url.pathname.endsWith("/history");
      if (!row) throw Object.assign(new Error("not found"), { status: 404 });
      if ((history ? row.historyFails : row.fail)) throw Object.assign(new Error("unavailable"), { status: 503 });
      if (history) return { items: row.live ? [{ version: row.liveVersion, publishedAt: "2026-12-14T10:00:00Z", action: "publish", document: structuredClone(row.live) }] : [] } as T;
      const { version, liveVersion, usesStandard, document } = row;
      return structuredClone({ version, liveVersion, usesStandard, document }) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "PUT", path, body });
      return { version: 5 } as T;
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
const app = (name: "rider_app_config" | "driver_app_config", zoneId: string, card: unknown, extra: Doc = {}): Doc => ({ ...sample(name), zoneId, cardPayments: card, ...extra });

/** Z001 = the source; Z002 has its own rider document; Z003 is on the Standard of SE. */
function server(z002Rider: Partial<Row>, standardRider: Partial<Row>) {
  return fakeServer({
    // L-COPY-ALL-ZONES: the copy also reads each zone's Dispatch rules.
    "driver_app_config:standard-SE": { version: 1, liveVersion: 0, document: app("driver_app_config", "", OFF), live: app("driver_app_config", "", OFF) },
    "dispatch:Z001": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z001", searchStopAfterMin: 25 }, live: { ...sample("dispatch_document"), zoneId: "Z001", searchStopAfterMin: 25 } },
    "dispatch:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z002" }, live: { ...sample("dispatch_document"), zoneId: "Z002" } },
    "dispatch:Z003": { version: 3, liveVersion: 2, usesStandard: false, document: { ...sample("dispatch_document"), zoneId: "Z003" }, live: { ...sample("dispatch_document"), zoneId: "Z003" } },
    "driver_app_config:Z001": { version: 3, liveVersion: 2, usesStandard: false, document: app("driver_app_config", "Z001", ON, { offers: { source: true } }), live: app("driver_app_config", "Z001", ON, { offers: { source: true } }) },
    "rider_app_config:Z001": { version: 3, liveVersion: 2, usesStandard: false, document: app("rider_app_config", "Z001", ON, { busyLabel: { source: true } }), live: app("rider_app_config", "Z001", ON, { busyLabel: { source: true } }) },
    "driver_app_config:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: app("driver_app_config", "Z002", OFF), live: app("driver_app_config", "Z002", OFF) },
    "rider_app_config:Z002": { version: 3, liveVersion: 2, usesStandard: false, document: app("rider_app_config", "Z002", OFF), live: app("rider_app_config", "Z002", OFF), ...z002Rider },
    "driver_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: app("driver_app_config", "", OFF) },
    "rider_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: app("rider_app_config", "", OFF) },
    "rider_app_config:standard-SE": { version: 3, liveVersion: 2, document: app("rider_app_config", "", OFF), live: app("rider_app_config", "", OFF), ...standardRider },
  });
}

async function copy(fake: ReturnType<typeof fakeServer>) {
  const was = (globalThis as { confirm?: unknown }).confirm;
  (globalThis as { confirm?: unknown }).confirm = () => true;
  try {
    return await createLiveSettings(fake.http, () => "2026-12-15T10:00:00Z").command("admin.config.copyAppToZones", { targetId: "Z001" });
  } finally {
    (globalThis as { confirm?: unknown }).confirm = was;
  }
}
/** The card value of each app document written for the zone: the riders' first, then the drivers' (L-COPY-ALL-ZONES). */
const cardWritten = (calls: Call[], zoneId: string) =>
  calls.filter((call) => call.method === "PUT" && !call.path.endsWith("/dispatch") && (call.body as { zoneId?: string }).zoneId === zoneId).map((call) => (call.body as { document: Doc }).document["cardPayments"]);

test("item 3: a zone's rider DRAFT says card on but its LIVE document says off: the copy writes off (what riders get)", async () => {
  const fake = server({ document: app("rider_app_config", "Z002", ON), live: app("rider_app_config", "Z002", OFF) }, {});
  const said = JSON.stringify(await copy(fake));
  assert.deepEqual(cardWritten(fake.calls, "Z002"), [OFF, OFF], "the unpublished draft is not what Z002's riders are served");
  assert.doesNotMatch(said, /not copied/i);
});

test("item 3: a zone on the Standard: the Standard's LIVE rider card is used, not its draft", async () => {
  const fake = server({}, { document: app("rider_app_config", "", ON), live: app("rider_app_config", "", OFF) });
  await copy(fake);
  assert.deepEqual(cardWritten(fake.calls, "Z003"), [OFF, OFF], "Z003's riders get the Standard's published card off");
});

test("item 3: a zone's live rider document cannot be read (History fails): skipped and named, nothing written", async () => {
  const fake = server({ historyFails: true }, {});
  const said = JSON.stringify(await copy(fake));
  assert.deepEqual(cardWritten(fake.calls, "Z002"), [], "Z002 is not written");
  assert.equal(cardWritten(fake.calls, "Z003").length, 2, "the other zones are still copied");
  assert.match(said, /Not copied to Södermalm/);
});

test("item 3: the Standard's live rider document cannot be read: the zone on it is skipped and named (no guess)", async () => {
  const fake = server({}, { historyFails: true });
  const said = JSON.stringify(await copy(fake));
  assert.deepEqual(cardWritten(fake.calls, "Z003"), [], "Z003 is not written");
  assert.deepEqual(cardWritten(fake.calls, "Z002"), [OFF, OFF], "Z002 (own live document) is copied as before");
  assert.match(said, /Not copied to Östermalm/);
});

test("item 3: a zone with its own rider row that never published it is served the Standard's LIVE card", async () => {
  const fake = server({ liveVersion: 0, document: app("rider_app_config", "Z002", ON), live: null }, { document: app("rider_app_config", "", ON), live: app("rider_app_config", "", OFF) });
  await copy(fake);
  assert.deepEqual(cardWritten(fake.calls, "Z002"), [OFF, OFF]);
});
