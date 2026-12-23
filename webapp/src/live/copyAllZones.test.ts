import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ConfigHttp } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";
import { copiedNoteText, copyDrafts, waitingDrafts, waitingDraftsLine, type CopyDeps } from "./copyAllZones.ts";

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

// K's orders on #504 (ANSWERS-B 2026-12-23 00:17, ledger L-COPY-ZONES-DRAFT).
const fill = (text: string, values: readonly (string | number)[] = []) => text.replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)]));
test("K order 1: before the press, the question names every zone with a waiting draft, in all three documents, and says it is thrown away", async () => {
  const waiting = fakeServer(rows({
    "dispatch:Z002": own(dispatch("Z002", { neighbours: { on: true, zoneIds: ["Z003"] }, searchStopAfterMin: 9 }), { live: dispatch("Z002", { neighbours: { on: true, zoneIds: ["Z003"] }, searchStopAfterMin: 5 }) }),
    "rider_app_config:Z002": own(rider("Z002", { busyLabel: { draft: true } }), { live: rider("Z002") }),
    "driver_app_config:Z002": own(driver("Z002", { longRide: { mode: "off" }, offers: { draft: true } }), { live: driver("Z002", { longRide: { mode: "off" } }) }),
  }));
  createLiveSettings(waiting.http, () => "2026-12-23T00:30:00Z");
  const found = await copyDrafts.check("Z001");
  assert.deepEqual(found, [{ zoneId: "Z002", zone: "Södermalm", docs: ["dispatch", "rider_app_config", "driver_app_config"] }]);
  assert.equal(waitingDraftsLine(found, fill), "Changes that are saved but not published will be thrown away in: Södermalm (Dispatch rules, Rider app, Driver app).");
  assert.deepEqual(waiting.calls.filter((call) => call.method !== "GET"), [], "the check writes nothing");
  // Only the driver draft waits: only that document is named.
  const one = fakeServer(rows({ "driver_app_config:Z002": own(driver("Z002", { longRide: { mode: "off" }, offers: { draft: true } }), { live: driver("Z002", { longRide: { mode: "off" } }) }) }));
  createLiveSettings(one.http, () => "2026-12-23T00:30:00Z");
  assert.deepEqual(await copyDrafts.check("Z001"), [{ zoneId: "Z002", zone: "Södermalm", docs: ["driver_app_config"] }]);
  // Nothing waits (a zone on the Standard has no draft of its own): nothing is named, no line.
  const clean = fakeServer(rows());
  createLiveSettings(clean.http, () => "2026-12-23T00:30:00Z");
  assert.deepEqual(await copyDrafts.check("Z001"), []);
  assert.equal(waitingDraftsLine([], fill), null);
  // The question shows it and the press waits for the check.
  const bar = readFileSync(new URL("./StandardBar.tsx", import.meta.url), "utf8");
  assert.match(bar, /<WaitingDrafts zoneId=\{zoneId\} \/>/);
});

test("K order 2: every publish of the copy carries the note \"Copied from {zone}\", and History shows it in the admin's language", async () => {
  const server = fakeServer(rows({ "dispatch:Z002": own(dispatch("Z002", { searchStopAfterMin: 5, reoffer: COMING_BACK })) }));
  await copy(server);
  const publishes = server.calls.filter((call) => call.method === "POST" && /^\/admin\/config\/[a-z_]+\/publish$/.test(call.path));
  assert.ok(publishes.length >= 5, `every document of both zones is published (${publishes.length})`);
  for (const call of publishes) assert.equal((call.body as { note?: string }).note, "Copied from Norrmalm", call.path);
  assert.equal(copiedNoteText("Copied from Norrmalm", (text, values) => fill(text === "Copied from {0}" ? "Kopierat från {0}" : text, values)), "Kopierat från Norrmalm");
  assert.equal(copiedNoteText("Night prices", (text) => `!${text}`), "Night prices", "another note is shown as written");
});

test("K order 3: when it stops in the middle of a zone, the message says which zone is half done and which documents it has", async () => {
  const first = fakeServer(rows(), { path: "/admin/config/dispatch", zoneId: "Z002" });
  await assert.rejects(copy(first), (error: Error) => {
    assert.equal(error.message, "Stopped at Södermalm: Refused. Södermalm is half done: new settings in Rider app, Driver app; not in Dispatch rules.");
    return true;
  });
  const later = fakeServer(rows(), { path: "/admin/config/dispatch", zoneId: "Z003" });
  await assert.rejects(copy(later), (error: Error) => {
    assert.equal(error.message, "Stopped at Östermalm: Refused. Östermalm is half done: new settings in Rider app, Driver app; not in Dispatch rules. These zones already have the settings: Södermalm.");
    return true;
  });
  // Stopped before anything of the zone was written: nothing is half done.
  const clean = fakeServer(rows(), { path: "/admin/config/rider_app_config", zoneId: "Z003" });
  await assert.rejects(copy(clean), (error: Error) => {
    assert.equal(error.message, "Stopped at Östermalm: Refused. These zones already have the settings: Södermalm.");
    return true;
  });
});

test("K order 1: a waiting draft is really thrown away, also when the zone's live settings already equal the copy", async () => {
  const card = sample("rider_app_config")["cardPayments"];
  const same = (zoneId: string, extra: Doc = {}) => driver(zoneId, { cardPayments: card, ...extra });
  const server = fakeServer(rows({
    "rider_app_config:Z002": own(rider("Z002")),
    "driver_app_config:Z001": own(same("Z001")),
    "driver_app_config:Z002": own(same("Z002", { offers: { draft: true } }), { live: same("Z002") }),
  }));
  createLiveSettings(server.http, () => "2026-12-23T00:30:00Z");
  assert.deepEqual((await copyDrafts.check("Z001")).map((zone) => zone.docs), [["driver_app_config"]], "the question names it");
  await copy(server);
  const sent = putFor(server.calls, "driver_app_config", "Z002");
  assert.ok(sent, "the zone's draft is written over, as the question said");
  assert.equal((sent.document["offers"] as Doc | undefined)?.["draft"], undefined, "the draft's change is gone");
});

// L-COPY-ZONES-UNCHECKED (Fable L and the supervisor, 2026-12-23 01:53): a zone whose read fails was skipped without a
// word, so the question said nothing and the copy could then throw away a draft the admin never saw. Now the check fails.
test("L-COPY-ZONES-UNCHECKED: a zone that cannot be read makes the check fail; a zone with nothing served is still no error", async () => {
  const fake = (draft: CopyDeps["draft"]): CopyDeps => ({
    http: {} as CopyDeps["http"],
    targets: () => ["Z001"],
    draft,
    isUnknown: () => false,
    published: async () => null,
    requireServerFor: async () => undefined,
    written: () => undefined,
  });
  await assert.rejects(waitingDrafts(fake(async () => { throw Object.assign(new Error("Server error"), { status: 500 }); }), "Z002"));
  assert.deepEqual(await waitingDrafts(fake(async () => null), "Z002"), [], "nothing served: skipped as before, no alarm");
});
