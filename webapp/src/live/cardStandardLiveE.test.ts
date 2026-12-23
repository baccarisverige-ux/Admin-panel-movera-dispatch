import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CARD_ON_QUESTION } from "../dispatch/cardPayments.ts";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import type { ConfigHttp, Doc } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Fable 2 follow-up E (contract.json#cardPayments.zoneSwitch):
 * E1 "Go back to Standard" decides "would card turn ON" from what riders are SERVED: the zone's live (published)
 *    document against the Standard's live document, never a draft (an unpublished draft is not what anyone gets).
 * E2 "Copy to all zones": a zone whose rider document cannot be read is skipped and named to the admin; its driver
 *    document never takes the Standard's card value in its place.
 */

const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
/** One scope's row: the draft the server holds and the live (published) document; `fail` = every read of it fails. */
type Row = { version: number; liveVersion: number; usesStandard?: boolean; document: Doc; live?: Doc | null; fail?: boolean; historyFails?: boolean };
type Call = { method: string; path: string; body?: unknown };

function fakeServer(rows: Record<string, Row>) {
  const calls: Call[] = [];
  const rowOf = (path: string) => {
    const url = new URL(`http://x${path}`);
    const scope = url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`;
    return { row: rows[`${url.pathname.split("/")[3]}:${scope}`], history: url.pathname.endsWith("/history") };
  };
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push({ method: "GET", path });
      const { row, history } = rowOf(path);
      if (!row) throw Object.assign(new Error("not found"), { status: 404 });
      if (row.fail || (history && row.historyFails)) throw Object.assign(new Error("unavailable"), { status: 503 });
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

/** Zone Z002 with its own rider + driver documents; the Standard of SE. Drafts and live documents set apart. */
function standardServer(zone: { draft: unknown; live: unknown }, standard: { draft: unknown; live: unknown }, extra: Partial<Row> = {}) {
  const both = (["rider_app_config", "driver_app_config"] as const).flatMap((name) => [
    [`${name}:Z002`, { version: 4, liveVersion: 3, usesStandard: false, document: app(name, "Z002", zone.draft), live: app(name, "Z002", zone.live), ...extra }],
    [`${name}:standard-SE`, { version: 3, liveVersion: 2, document: app(name, "", standard.draft), live: app(name, "", standard.live) }],
  ]);
  return fakeServer({ "dispatch:Z002": { version: 4, liveVersion: 3, usesStandard: false, document: sample("dispatch_document") }, ...Object.fromEntries(both) });
}
const DOCS = { docs: ["dispatch", "driver_app_config", "rider_app_config"] };
const useStandardPosts = (calls: Call[]) => calls.filter((call) => call.method === "POST" && call.path.endsWith("/use-standard"));
const backToStandard = (server: ReturnType<typeof fakeServer>, answer: boolean) =>
  withConfirm(answer, async () => createLiveSettings(server.http, () => "2026-12-15T10:00:00Z").command("admin.config.useStandard", { targetId: "Z002", value: DOCS }));

test("E1: the zone's LIVE card is off (an unpublished draft says on) and the Standard's live card is on: the card question is asked", async () => {
  const server = standardServer({ draft: ON, live: OFF }, { draft: ON, live: ON });
  const { asked, out } = await backToStandard(server, false);
  assert.deepEqual(asked, [CARD_ON_QUESTION], "riders here pay without card today; going back turns card on");
  assert.equal(out.status, "rejected");
  assert.deepEqual(useStandardPosts(server.calls), [], "No = no document goes back");
});

test("E1: the Standard's DRAFT says card on but its live document says off: nothing turns on, no question", async () => {
  const server = standardServer({ draft: OFF, live: OFF }, { draft: ON, live: OFF });
  const { asked, out } = await backToStandard(server, false);
  assert.deepEqual(asked, [], "the Standard's riders are served card off; the draft is not what the zone would get");
  assert.equal(out.status, "fulfilled");
  assert.equal(useStandardPosts(server.calls).length, 3);
});

test("E1: the zone's live document cannot be read: nothing goes back (no guess from a draft)", async () => {
  const server = standardServer({ draft: OFF, live: OFF }, { draft: OFF, live: OFF }, { historyFails: true });
  const { out } = await backToStandard(server, true);
  assert.equal(out.status, "rejected");
  assert.deepEqual(useStandardPosts(server.calls), []);
});

function copyServer(z002Rider: Partial<Row>) {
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
    "driver_app_config:Z003": { version: 3, liveVersion: 2, usesStandard: false, document: app("driver_app_config", "Z003", OFF), live: app("driver_app_config", "Z003", OFF) },
    "rider_app_config:Z003": { version: 3, liveVersion: 2, usesStandard: false, document: app("rider_app_config", "Z003", OFF), live: app("rider_app_config", "Z003", OFF) },
    "rider_app_config:standard-SE": { version: 2, liveVersion: 2, document: app("rider_app_config", "", ON), live: app("rider_app_config", "", ON) },
  });
}
const putsFor = (calls: Call[], zoneId: string) => calls.filter((call) => call.method === "PUT" && (call.body as { zoneId?: string }).zoneId === zoneId);

test("E2: Copy to all zones skips a zone whose rider document cannot be read and names it; never the Standard's card", async () => {
  const server = copyServer({ fail: true });
  const { out } = await withConfirm(true, async () => createLiveSettings(server.http, () => "2026-12-15T10:00:00Z").command("admin.config.copyAppToZones", { targetId: "Z001" }));
  assert.equal(out.status, "fulfilled", "the other zones are still copied");
  assert.deepEqual(putsFor(server.calls, "Z002"), [], "Z002 is not written: its riders' card value is unknown");
  assert.equal(putsFor(server.calls, "Z003").length, 3, "Z003 is copied: riders, drivers and Dispatch rules");
  const said = JSON.stringify((out as PromiseFulfilledResult<unknown>).value);
  assert.match(said, /Södermalm/, "the skipped zone is named to the admin");
  assert.match(said, /not copied/i);
});

test("E2: the skipped-zone report is translated (en/sv/fr)", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const key = "Not copied to {0}: its settings could not be read. Try again.";
  try {
    setLanguage("en");
    assert.equal(tr(key, ["Södermalm"]), "Not copied to Södermalm: its settings could not be read. Try again.");
    for (const language of ["sv", "fr"] as const) {
      setLanguage(language);
      const text = tr(key, ["Södermalm"]);
      assert.match(text, /Södermalm/);
      setLanguage("en");
      assert.notEqual(text, tr(key, ["Södermalm"]), `${language} has its own text`);
    }
  } finally {
    setLanguage("en");
  }
});
