import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ConfigHttp } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Ledger L-COPY-ALL-ZONES (boss 2026-12-22): "Copy to all zones" copies ALL zone dispatch settings, also the search
 * limit and the offer that comes back; before, only the driver app document was copied. What stays each zone's own:
 * Card & Apple Pay and its debt tries, the long ride, the neighbour zones.
 */
type Doc = Record<string, unknown>;
type Row = { version: number; liveVersion: number; usesStandard?: boolean; document: Doc; live?: Doc; fail?: boolean };
type Call = { method: string; path: string; body?: unknown };
type Put = { path: string; zoneId: string; document: Doc; removeKeys?: string[]; expectedVersion: number };
const sample = (name: string): Doc => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;

function fakeServer(rows: Record<string, Row>, refuse?: { path: string; zoneId: string }) {
  const calls: Call[] = [];
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push({ method: "GET", path });
      const url = new URL(`http://x${path}`);
      const found = rows[`${url.pathname.split("/")[3]}:${url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`}`];
      if (!found) throw Object.assign(new Error("not found"), { status: 404 });
      if (found.fail) throw Object.assign(new Error("slow"), { status: 503 });
      if (url.pathname.endsWith("/history")) return { items: found.liveVersion > 0 ? [{ version: found.liveVersion, publishedAt: "2026-12-14T10:00:00Z", action: "publish", document: structuredClone(found.live ?? found.document) }] : [] } as T;
      return structuredClone(found) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "PUT", path, body });
      if (refuse && path === refuse.path && (body as { zoneId: string }).zoneId === refuse.zoneId) throw Object.assign(new Error("Refused."), { status: 403 });
      return { version: (body as { expectedVersion: number }).expectedVersion + 1 } as T;
    },
    post: async <T,>(path: string, body: unknown) => {
      calls.push({ method: "POST", path, body });
      return { version: 9 } as T;
    },
  };
  return { http, calls };
}

const dispatch = (zoneId: string, extra: Doc = {}): Doc => ({ ...sample("dispatch_document"), zoneId, ...extra });
const rider = (zoneId: string, extra: Doc = {}): Doc => ({ ...sample("rider_app_config"), zoneId, ...extra });
const driver = (zoneId: string, extra: Doc = {}): Doc => ({ ...sample("driver_app_config"), zoneId, ...extra });
const COMING_BACK = { afterRadar: true, afterExclusive: true, as: "exclusive", othersFirst: true, waitSeconds: 45 };
const LIMIT_AND_BACK = { searchStopAfterMin: 25, reoffer: COMING_BACK, neighbours: { on: true, zoneIds: ["Z002"] } };
const own = (document: Doc, extra: Partial<Row> = {}): Row => ({ version: 4, liveVersion: 3, usesStandard: false, document, ...extra });

function rows(patch: Record<string, Row> = {}): Record<string, Row> {
  const standard = { dispatch: dispatch(""), rider: rider("", { busyLabel: { standard: true } }), driver: driver("") };
  return {
    "dispatch:Z001": own(dispatch("Z001", LIMIT_AND_BACK)),
    "rider_app_config:Z001": own(rider("Z001", { shareTrip: { source: true }, cancelFees: { source: true }, cardPayments: { on: true, holdPercent: 25 }, cardDebtRetry: { enabled: true, triesPerDay: 3, maxTries: 8 } })),
    "driver_app_config:Z001": own(driver("Z001", { offers: { source: true }, longRide: { mode: "on" } })),
    "dispatch:Z002": own(dispatch("Z002", { neighbours: { on: true, zoneIds: ["Z003"] }, searchStopAfterMin: 5 })),
    "rider_app_config:Z002": own(rider("Z002", { cardPayments: { on: false, holdPercent: 20 }, cardDebtRetry: { enabled: false, triesPerDay: 1, maxTries: 1 } })),
    "driver_app_config:Z002": own(driver("Z002", { longRide: { mode: "off" } })),
    "dispatch:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: standard.dispatch },
    "rider_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: standard.rider },
    "driver_app_config:Z003": { version: 1, liveVersion: 0, usesStandard: true, document: standard.driver },
    "dispatch:standard-SE": { version: 2, liveVersion: 2, document: standard.dispatch },
    "rider_app_config:standard-SE": { version: 2, liveVersion: 2, document: standard.rider },
    "driver_app_config:standard-SE": { version: 2, liveVersion: 2, document: standard.driver },
    ...patch,
  };
}
const putsOf = (calls: Call[], doc: string): Put[] => calls.filter((call) => call.method === "PUT" && call.path === `/admin/config/${doc}`).map((call) => ({ path: call.path, ...(call.body as Omit<Put, "path">) }));
const putFor = (calls: Call[], doc: string, zoneId: string): Put => putsOf(calls, doc).find((put) => put.zoneId === zoneId)!;
async function copy(server: ReturnType<typeof fakeServer>, targetId = "Z001"): Promise<string> {
  const out = await createLiveSettings(server.http, () => "2026-12-22T10:00:00Z").command("admin.config.copyAppToZones", { targetId });
  return typeof out === "string" ? out : JSON.stringify(out);
}

test("L-COPY-ALL-ZONES: every zone gets the search limit, the offer that comes back and every other Dispatch rule, live", async () => {
  const server = fakeServer(rows());
  await copy(server);
  for (const id of ["Z002", "Z003"]) {
    const sent = putFor(server.calls, "dispatch", id);
    assert.ok(sent, `${id}: the Dispatch rules are written`);
    assert.equal(sent.document["searchStopAfterMin"], 25, `${id}: search limit`);
    assert.deepEqual(sent.document["reoffer"], COMING_BACK, `${id}: coming back`);
    for (const key of ["radar", "exclusive", "choose", "waiting"]) assert.deepEqual(sent.document[key], dispatch("Z001")[key], `${id}: ${key}`);
    assert.equal(sent.document["zoneId"], id);
    assert.ok(server.calls.some((call) => call.method === "POST" && call.path === "/admin/config/dispatch/publish" && (call.body as Doc)["zoneId"] === id), `${id}: published, not only saved`);
  }
  assert.ok(!putsOf(server.calls, "dispatch").some((put) => put.zoneId === "Z001" || put.zoneId === undefined), "the source and the Standard are not written");
});

test("L-COPY-ALL-ZONES: the neighbour zones stay each zone's own", async () => {
  const server = fakeServer(rows());
  await copy(server);
  assert.deepEqual(putFor(server.calls, "dispatch", "Z002").document["neighbours"], { on: true, zoneIds: ["Z003"] });
  assert.deepEqual(putFor(server.calls, "dispatch", "Z003").document["neighbours"], dispatch("")["neighbours"]);
});

test("L-COPY-ALL-ZONES: the riders' side of the Dispatch rules goes too; card, debt tries and long ride never", async () => {
  const server = fakeServer(rows());
  await copy(server);
  const z2 = putFor(server.calls, "rider_app_config", "Z002").document;
  assert.deepEqual([z2["shareTrip"], z2["cancelFees"]], [{ source: true }, { source: true }]);
  assert.deepEqual([z2["cardPayments"], z2["cardDebtRetry"]], [{ on: false, holdPercent: 20 }, { enabled: false, triesPerDay: 1, maxTries: 1 }]);
  assert.deepEqual(putFor(server.calls, "rider_app_config", "Z003").document["cardPayments"], rider("")["cardPayments"], "Z003: what its riders get from the Standard");
  assert.deepEqual(putFor(server.calls, "driver_app_config", "Z002").document["longRide"], { mode: "off" });
});

test("L-COPY-ALL-ZONES: only what is live is copied, never a draft of the Dispatch rules or of the riders' side", async () => {
  const server = fakeServer(rows({
    "dispatch:Z001": own(dispatch("Z001", { searchStopAfterMin: 99 }), { live: dispatch("Z001", LIMIT_AND_BACK) }),
    "rider_app_config:Z001": own(rider("Z001", { shareTrip: { draft: true } }), { live: rider("Z001", { shareTrip: { live: true } }) }),
    "rider_app_config:Z002": own(rider("Z002", { features: { draft: true } }), { live: rider("Z002", { features: { live: true } }) }),
  }));
  await copy(server);
  assert.equal(putFor(server.calls, "dispatch", "Z002").document["searchStopAfterMin"], 25);
  const z2 = putFor(server.calls, "rider_app_config", "Z002").document;
  assert.deepEqual(z2["shareTrip"], { live: true });
  assert.equal((z2["features"] as Doc)["live"], true, "a waiting draft of the other zone does not go live with the copy");
});

test("L-COPY-ALL-ZONES: a driver settings draft of the source is never copied: the admin is told to publish or discard it, nothing is written", async () => {
  for (const source of ["Z001", "standard-SE"]) {
    const live = driver(source === "Z001" ? source : "", { offers: { live: true } });
    const server = fakeServer(rows({ [`driver_app_config:${source}`]: own({ ...live, offers: { draft: true } }, { live }) }));
    await assert.rejects(copy(server, source), /^Error: Publish or discard the driver settings draft of .+ first\.$/, source);
    assert.deepEqual(server.calls.filter((call) => call.method !== "GET"), [], `${source}: nothing is written`);
  }
});

test("L-COPY-ALL-ZONES: a waiting driver draft of another zone does not go live with the copy", async () => {
  const live = driver("Z002", { longRide: { mode: "off" } });
  const server = fakeServer(rows({ "driver_app_config:Z002": own({ ...live, longRide: { mode: "on" } }, { live }) }));
  await copy(server);
  assert.deepEqual(putFor(server.calls, "driver_app_config", "Z002").document["longRide"], { mode: "off" });
});

test("L-COPY-ALL-ZONES: a value the source does not have is taken away in the other zone, not kept by the server", async () => {
  const source = dispatch("Z001");
  delete source["searchStopAfterMin"];
  delete source["reoffer"];
  const server = fakeServer(rows({ "dispatch:Z001": own(source), "dispatch:Z002": own(dispatch("Z002", { searchStopAfterMin: 5, reoffer: COMING_BACK })) }));
  await copy(server);
  assert.deepEqual(putFor(server.calls, "dispatch", "Z002").removeKeys, ["searchStopAfterMin", "reoffer"]);
  assert.equal(putFor(server.calls, "dispatch", "Z003").removeKeys, undefined, "nothing to take away: nothing is named");
});

test("L-COPY-ALL-ZONES: a zone that cannot be read is named and gets nothing; a source that cannot be read stops all", async () => {
  const one = fakeServer(rows({ "dispatch:Z002": own(dispatch("Z002"), { fail: true }) }));
  assert.match(await copy(one), /Not copied to Södermalm/);
  assert.ok(!one.calls.some((call) => call.method === "PUT" && (call.body as Doc)["zoneId"] === "Z002"), "no part of it is written");
  assert.ok(putFor(one.calls, "dispatch", "Z003"), "the other zone is copied");
  const all = fakeServer(rows({ "dispatch:Z001": own(dispatch("Z001"), { fail: true }) }));
  await assert.rejects(copy(all));
  assert.deepEqual(all.calls.filter((call) => call.method !== "GET"), [], "nothing is written");
});

test("L-COPY-ALL-ZONES: from the Standard, a zone that uses it stays on it; a zone with rules of its own gets the Standard's", async () => {
  const server = fakeServer(rows({ "dispatch:standard-SE": { version: 2, liveVersion: 2, document: dispatch("", { searchStopAfterMin: 33 }) } }));
  await copy(server, "standard-SE");
  assert.equal(putFor(server.calls, "dispatch", "Z002").document["searchStopAfterMin"], 33);
  assert.equal(putFor(server.calls, "dispatch", "Z003"), undefined);
  assert.equal(putFor(server.calls, "rider_app_config", "Z003"), undefined);
});

test("L-COPY-ALL-ZONES: a refusal halfway says where it stopped and which zones already have the settings", async () => {
  const server = fakeServer(rows(), { path: "/admin/config/dispatch", zoneId: "Z003" });
  await assert.rejects(copy(server), (error: Error) => /Stopped at/.test(error.message) && /Refused\./.test(error.message) && /Södermalm/.test(error.message));
});

test("L-COPY-ALL-ZONES: the question lists what is copied and what stays each zone's own", () => {
  const bar = readFileSync(new URL("./StandardBar.tsx", import.meta.url), "utf8");
  assert.match(bar, /details=\{COPIED_LIST\.map\(\(line\) => tr\(line\)\)\}/);
  const list = readFileSync(new URL("./copyAllZones.ts", import.meta.url), "utf8");
  for (const word of ["Search limit", "Coming back to a driver", "Radar", "Exclusive", "Reservations", "Neighbour zones", "Card & Apple Pay", "Long ride", "The drivers' settings of every zone become the zone's own"]) assert.ok(list.includes(word), word);
});

// Row L-COPY-ZONES-DRAFT (supervisor 2026-12-23, K's orders, ANSWERS-B 00:17): the copy throws away a waiting draft of
// another zone (all three documents). 1. The question names those zones before the press and says it; 2. every publish
// of the copy carries a note, so History says where it came from; 3. a stop in the middle names the zone left half done.
const settingsOf = (server: ReturnType<typeof fakeServer>) => createLiveSettings(server.http, () => "2026-12-22T10:00:00Z");

test("L-COPY-ZONES-DRAFT 1: the zones with a waiting draft in any of the three documents are named before the press", async () => {
  const dispatchDraft = fakeServer(rows({ "dispatch:Z002": own(dispatch("Z002", { searchStopAfterMin: 99 }), { live: dispatch("Z002", { searchStopAfterMin: 5 }) }) }));
  assert.deepEqual(await settingsOf(dispatchDraft).readSlice("copyDrafts:Z001", []), ["Södermalm"]);
  assert.deepEqual(dispatchDraft.calls.filter((call) => call.method !== "GET"), [], "reading writes nothing");
  const riderDraft = fakeServer(rows({ "rider_app_config:Z002": own(rider("Z002", { features: { draft: true } }), { live: rider("Z002", { features: { live: true } }) }) }));
  assert.deepEqual(await settingsOf(riderDraft).readSlice("copyDrafts:Z001", []), ["Södermalm"]);
  const live = driver("Z002", { longRide: { mode: "off" } });
  const driverDraft = fakeServer(rows({ "driver_app_config:Z002": own({ ...live, offers: { draft: true } }, { live }) }));
  assert.deepEqual(await settingsOf(driverDraft).readSlice("copyDrafts:Z001", []), ["Södermalm"]);
  // Nothing waits (each zone's live document is its draft; Z003 uses the Standard): no zone is named.
  assert.deepEqual(await settingsOf(fakeServer(rows())).readSlice("copyDrafts:Z001", []), []);
});

test("L-COPY-ZONES-DRAFT 1: the question says it, in en / sv / fr", async () => {
  const bar = readFileSync(new URL("./StandardBar.tsx", import.meta.url), "utf8");
  assert.match(bar, /drafts\.length \? <> \{tr\(DRAFTS_THROWN_AWAY, \[drafts\.join\(", "\)\]\)\}<\/> : null/);
  const { tr, setLanguage, registerDictionary } = await import("../i18n/core.ts");
  const { sv } = await import("../i18n/sv.ts");
  const { fr } = await import("../i18n/fr.ts");
  const { DRAFTS_THROWN_AWAY } = await import("./copyAllZones.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("en");
    assert.equal(tr(DRAFTS_THROWN_AWAY, ["Södermalm"]), "Changes not published yet in Södermalm are thrown away.");
    setLanguage("sv");
    assert.equal(tr(DRAFTS_THROWN_AWAY, ["Södermalm"]), "Ändringar som inte är publicerade än i Södermalm kastas bort.");
    setLanguage("fr");
    assert.equal(tr(DRAFTS_THROWN_AWAY, ["Södermalm"]), "Les modifications pas encore publiées de Södermalm sont supprimées.");
  } finally {
    setLanguage("en");
  }
});

test("L-COPY-ZONES-DRAFT 2: every publish of the copy carries the note \"Copied from {zone}\"", async () => {
  const server = fakeServer(rows());
  await copy(server);
  const publishes = server.calls.filter((call) => call.method === "POST" && call.path.endsWith("/publish"));
  assert.ok(publishes.length >= 4, `${publishes.length} publishes`);
  for (const call of publishes) assert.equal((call.body as { note?: string }).note, "Copied from Norrmalm", call.path);
});

test("L-COPY-ZONES-DRAFT 3: a stop in the first zone, after some of its documents, names it as half done", async () => {
  const server = fakeServer(rows(), { path: "/admin/config/dispatch", zoneId: "Z002" });
  await assert.rejects(copy(server), (error: Error) => {
    assert.match(error.message, /Refused\./);
    assert.match(error.message, /Södermalm is half done: some of its settings are copied, the others are not\. Copy again\./);
    return true;
  });
  // Before any document of the zone: it is not half done.
  const first = fakeServer(rows(), { path: "/admin/config/rider_app_config", zoneId: "Z002" });
  await assert.rejects(copy(first), (error: Error) => !/half done/.test(error.message));
});
