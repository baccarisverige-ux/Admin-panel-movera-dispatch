import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyConfig, normalizeConfig, publishConfig, type ConfigBook, type FeatureSwitch } from "../config/book.ts";
import type { ConfigHttp, Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Settings › Features on live: the rider's wallet and what drivers see of their own numbers are the server's. They are
 * read per zone; a publish sends only the switches an admin set himself, only where the server has another value, and
 * never switches anything by itself.
 */
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const rider = (features: Doc = {}): Doc => { const doc = sample("rider_app_config"); return { ...doc, features: { ...(doc["features"] as Doc), kept: true, ...features } }; };
const driver = (features: Doc = {}): Doc => { const doc = sample("driver_app_config"); return { ...doc, features: { ...(doc["features"] as Doc), showRating: true, showAcceptance: false, showCancellation: false, ...features } }; };
type Seed = Parameters<typeof fakeConfigServer>[0];
/** Sweden's Standard: wallet off. Z001 is on the Standard; Z002 has its own documents, wallet on. */
const seed = (more: Seed = {}): Seed => ({
  "rider_app_config:standard-SE": { liveVersion: 1, document: rider({ wallet: false }) },
  "driver_app_config:standard-SE": { liveVersion: 1, document: driver() },
  "rider_app_config:Z002": { liveVersion: 2, document: rider({ wallet: true }) },
  "driver_app_config:Z002": { liveVersion: 2, document: driver() },
  ...more,
});
const OFF = { rider: { wallet: false }, driver: { showRating: true, showAcceptance: false, showCancellation: false } };

function open(from: Seed = seed(), fail: (method: string, path: string, body?: unknown) => boolean = () => false) {
  const server = fakeConfigServer(from);
  const down = () => Object.assign(new Error("down"), { status: 503 });
  const http: ConfigHttp = {
    json: async (path) => { if (fail("GET", path)) throw down(); return server.http.json(path); },
    put: async (path, body) => { if (fail("PUT", path, body)) throw down(); return server.http.put(path, body); },
    post: async (path, body) => { if (fail("POST", path, body)) throw down(); return server.http.post(path, body); },
  };
  const settings = createLiveSettings(http, () => "2026-12-25T10:00:00Z");
  return { server, settings, shown: async (zones: string) => settings.readSlice(`configFeatures:${zones}`, {}) };
}
/** The admin sets switches on the page (each one he touched is marked) and publishes to `zones`. */
async function send(at: ReturnType<typeof open>, chosen: Record<string, boolean>, zones: string, more: (book: ConfigBook) => ConfigBook = (book) => book) {
  const start = normalizeConfig((await at.settings.readSlice("config", emptyConfig())) as ConfigBook);
  const switches = start.draft.switches.map((item) => (item.id in chosen ? ({ ...item, on: chosen[item.id]!, chosen: true } as FeatureSwitch) : item));
  const draft = more({ ...start, draft: { ...start.draft, switches } });
  const made = publishConfig(draft, "adm_1", "2026-12-25T10:00:00Z", { direct: true });
  assert.equal(made.error, undefined);
  const said = await at.settings.command("admin.config.publish", { targetId: "configuration", value: made.book, scope: zones });
  return typeof said === "string" ? said : (said as { message: string }).message;
}
const puts = (at: ReturnType<typeof open>) => at.server.writes().filter((line) => line.startsWith("PUT")).map((line) => line.replace("PUT /admin/config/", ""));
const live = (at: ReturnType<typeof open>, key: string) => ({ ...at.server.liveDocument(key), version: 0, publishedAt: "" }) as Doc;
const stamped = (doc: Doc) => ({ ...doc, version: 0, publishedAt: "" });

test("the page shows what each zone is served: the wallet is off on the server, so it is off here", async () => {
  assert.deepEqual(await open().shown("Z001,Z002"), { Z001: OFF, Z002: { ...OFF, rider: { wallet: true } } });
});

test("a switch the document lacks follows the contract's own `performance`", async () => {
  const doc = sample("driver_app_config");
  const at = open(seed({ "driver_app_config:Z002": { liveVersion: 2, document: { ...doc, features: { scheduledRides: true, performance: true } } } }));
  assert.deepEqual(((await at.shown("Z002")) as Record<string, Doc>)["Z002"]!["driver"], { showRating: true, showAcceptance: true, showCancellation: true });
  await send(at, { showRating: false }, "Z002");
  assert.deepEqual(live(at, "driver_app_config:Z002")["features"], { scheduledRides: true, performance: true, showRating: false }, "the others stay as they were");
});

test("the last number shown is switched off: `performance` goes with it, and nothing else is switched", async () => {
  const at = open();
  await send(at, { showRating: false }, "Z002");
  assert.deepEqual(live(at, "driver_app_config:Z002"), stamped(driver({ showRating: false, performance: false })));
  const none = open(seed({ "driver_app_config:Z002": { liveVersion: 2, document: { ...sample("driver_app_config"), features: { performance: false } } } }));
  await send(none, { showRating: true }, "Z002");
  assert.deepEqual(live(none, "driver_app_config:Z002")["features"], { performance: true, showRating: true, showAcceptance: false, showCancellation: false });
});

test("only the switch the admin set is sent, only to the zones that have another value", async () => {
  const at = open();
  await send(at, { wallet: true }, "standard-SE,Z001,Z002");
  assert.deepEqual(puts(at), ["rider_app_config country=SE"], "Z001 gets it through the Standard, Z002 has it already");
  assert.deepEqual(live(at, "rider_app_config:standard-SE"), stamped(rider({ wallet: true })));
});

test("a switch set to what this panel starts from is still sent when the server has another value", async () => {
  const at = open();
  await send(at, { wallet: true }, "Z001");
  assert.deepEqual(puts(at), ["rider_app_config Z001"]);
  assert.equal((live(at, "rider_app_config:Z001")["features"] as Doc)["wallet"], true);
  assert.equal((live(at, "rider_app_config:standard-SE")["features"] as Doc)["wallet"], false);
});

for (const [name, from, fail] of [
  ["cannot be read", seed(), (method: string, path: string) => method === "GET" && path.startsWith("/admin/config/rider_app_config") && path.includes("Z002")],
  ["has a wallet value that is not understood", seed({ "rider_app_config:Z002": { liveVersion: 2, document: rider({ wallet: "yes" }) } }), () => false],
  ["does not exist", { "driver_app_config:Z002": { liveVersion: 2, document: driver() }, "rider_app_config:Z003": { liveVersion: 2, document: rider({ wallet: true }) } }, () => false],
] as const) {
  test(`a rider document that ${name}: shown as not read, and a wallet publish is refused before anything is written`, async () => {
    const at = open(from as Seed, fail);
    assert.equal(((await at.shown("Z002")) as Record<string, Doc>)["Z002"]!["rider"], null);
    await assert.rejects(send(at, { wallet: false }, "Z003,Z002"), /Could not be read from the server/);
    assert.deepEqual(at.server.writes(), []);
  });
}

test("opening Settings, and publishing a switch the server already has, write nothing", async () => {
  const at = open();
  await at.shown("standard-SE,Z001,Z002");
  await send(at, { wallet: false }, "standard-SE,Z001");
  assert.deepEqual(at.server.writes(), []);
});

test("something of the page the server has no place for is refused by name, never said to be published", async () => {
  const at = open();
  const text = (book: ConfigBook) => ({ ...book, draft: { ...book.draft, reasons: book.draft.reasons.map((item) => (item.id === "lost_item" ? { ...item, en: "Lost property" } : item)) } });
  await assert.rejects(send(at, { wallet: true }, "Z001", text), /cannot be saved on the server yet.*Reason lost_item text changed/);
  await assert.rejects(send(at, {}, "Z001", text), /cannot be saved on the server yet/);
  assert.deepEqual(at.server.writes(), []);
});

test("other app settings of the zone that are saved but not published are not made live by a switch", async () => {
  const at = open();
  await at.server.http.put("/admin/config/rider_app_config", { expectedVersion: 3, zoneId: "Z002", document: { ...rider({ wallet: true }), tips: [] } });
  const before = at.server.writes().length;
  await assert.rejects(send(at, { wallet: false }, "Z002"), /saved but not published/);
  assert.equal(at.server.writes().length, before);
});

test("a write that fails names what was not saved; the switch stays set and can be published again", async () => {
  let broken = true;
  const at = open(seed({ "rider_app_config:Z003": { liveVersion: 2, document: rider({ wallet: true }) } }), (method, _path, body) => broken && method === "PUT" && (body as { zoneId?: string }).zoneId === "Z003");
  await assert.rejects(send(at, { wallet: false }, "Z002,Z003"), /Not saved: Features · .+\./);
  broken = false;
  const kept = normalizeConfig((await at.settings.readSlice("config", emptyConfig())) as ConfigBook);
  assert.equal(kept.publications.length, 0, "it is not listed as published");
  await send(at, { wallet: false }, "Z002,Z003");
  assert.deepEqual(["Z002", "Z003"].map((id) => (live(at, `rider_app_config:${id}`)["features"] as Doc)["wallet"]), [false, false]);
});

test("after a publish no switch is marked as set any more: the next publish does not send it again", async () => {
  const at = open();
  await send(at, { wallet: true }, "Z001");
  const book = normalizeConfig((await at.settings.readSlice("config", emptyConfig())) as ConfigBook);
  assert.equal(book.draft.switches.some((item) => (item as { chosen?: boolean }).chosen), false);
  assert.equal(book.publications.length, 1);
  const before = puts(at).length;
  await send(at, { showRating: false }, "Z002");
  assert.deepEqual(puts(at).slice(before), ["driver_app_config Z002"]);
});
