import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DISPATCH_KEY, draftRules, emptyDispatchBook, liveCountry, liveRules, normalizeDispatchBook, publish, type CountryDispatch, type DispatchBook, type ZoneDispatch } from "../dispatch/rules.ts";
import { dispatchDocumentOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * MONEY: the Dispatch rules of a whole country (work hours and rest, the driver's share of the no-show fee, the cancel
 * reasons) are the server's: read from the country's Standard, sent to the Standard and to every zone of the country
 * with documents of its own, only where the admin changed them, and never said to be live when they were not saved.
 */
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const LIMITS = { maxHoursPerDay: 9, restMinutes: 45, resetAfterOfflineHours: 8, keptByServer: 3 };
const driver = (more: Doc = {}): Doc => {
  const doc = sample("driver_app_config");
  const texts = doc["texts"] as { byLanguage: Record<string, Doc> };
  return {
    ...doc,
    drivingLimits: LIMITS,
    waiting: { ...(doc["waiting"] as Doc), driverSharePct: 65 },
    cancelReasons: { ...(doc["cancelReasons"] as Doc), driverBeforeTrip: ["rider_not_at_pickup", "other_before_start"] },
    texts: { ...texts, byLanguage: { ...texts.byLanguage, en: { ...texts.byLanguage["en"], "cancelReason.rider_not_at_pickup": "Nobody came" } } },
    ...more,
  };
};
const rider = (): Doc => ({ ...sample("rider_app_config"), cancelReasons: [{ code: "plans_changed", title: "New plans" }, { code: "something_else", title: "Else" }] });
const rules = (id: string) => dispatchDocumentOf(liveRules(emptyDispatchBook(), id), id, null);

type Seed = Parameters<typeof fakeConfigServer>[0];
/** Sweden's Standard; Z001 on the Standard; Z002 its own of everything; Z003 the Standard's rules but its own app documents. */
const seed = (more: Seed = {}): Seed => ({
  "dispatch:standard-SE": { liveVersion: 1, document: rules("standard-SE") },
  "dispatch:Z002": { liveVersion: 2, document: rules("Z002") },
  "driver_app_config:standard-SE": { liveVersion: 1, document: driver() },
  "driver_app_config:Z002": { liveVersion: 2, document: driver({ drivingLimits: { ...LIMITS, restMinutes: 20 } }) },
  "driver_app_config:Z003": { liveVersion: 2, document: driver() },
  "rider_app_config:standard-SE": { liveVersion: 1, document: rider() },
  "rider_app_config:Z002": { liveVersion: 2, document: rider() },
  "dispatch:standard-FR": { liveVersion: 1, document: rules("standard-FR") },
  "driver_app_config:standard-FR": { liveVersion: 1, document: driver() },
  "rider_app_config:standard-FR": { liveVersion: 1, document: rider() },
  ...more,
});

function open(from: Seed = seed(), fail: (method: string, path: string, body?: unknown) => boolean = () => false) {
  const server = fakeConfigServer(from);
  const down = () => Object.assign(new Error("down"), { status: 503 });
  const http: ConfigHttp = {
    json: async (path) => { if (fail("GET", path)) throw down(); return server.http.json(path); },
    put: async (path, body) => { if (fail("PUT", path, body)) throw down(); return server.http.put(path, body); },
    post: async (path, body) => { if (fail("POST", path, body)) throw down(); return server.http.post(path, body); },
  };
  const settings = createLiveSettings(http, () => "2026-12-25T10:00:00Z");
  return { server, read: async () => normalizeDispatchBook(await settings.readSlice(DISPATCH_KEY, emptyDispatchBook())), settings };
}
async function send(at: ReturnType<typeof open>, book: DispatchBook, country: ((rules: CountryDispatch) => void) | null, zones: Record<string, (zone: ZoneDispatch) => void> = {}) {
  const next = structuredClone(liveCountry(book, "SE"));
  country?.(next);
  const working = Object.fromEntries(Object.entries(zones).map(([id, change]) => { const zone = structuredClone(draftRules(book, id)); change(zone); return [id, zone]; }));
  const made = publish(book, working, country ? { SE: next } : {}, Object.keys(zones), "adm_1", "2026-12-25T10:00:00Z", "test", { direct: true });
  assert.equal(made.error, undefined);
  return String(await at.settings.command("admin.dispatch.publish", { targetId: "dispatch rules", value: made.book }));
}
const writes = (at: ReturnType<typeof open>) => at.server.writes().filter((line) => line.startsWith("PUT")).map((line) => line.replace("PUT /admin/config/", ""));
const live = (at: ReturnType<typeof open>, key: string) => ({ ...at.server.liveDocument(key), version: 0, publishedAt: "" }) as Doc;
const stamped = (doc: Doc) => ({ ...doc, version: 0, publishedAt: "" });
const unreadOf = (book: DispatchBook) => (liveCountry(book, "SE") as CountryDispatch & { unread?: unknown }).unread;

test("R1: the country's rules are read back from the server", async () => {
  const country = liveCountry(await open().read(), "SE");
  assert.deepEqual([country.rest.workHours, country.rest.restMinutes, country.rest.resetAfterOfflineHours], [9, 45, 8]);
  assert.equal(country.noShowDriverSharePct, 65);
  assert.deepEqual(country.cancelReasons.groups.driverBeforeTrip.map((item) => [item.code, item.title.en]), [["rider_not_at_pickup", "Nobody came"], ["other_before_start", "Other reason"]]);
  assert.deepEqual(country.cancelReasons.groups.rider.map((item) => [item.code, item.title.en]), [["plans_changed", "New plans"], ["something_else", "Else"]]);
});

test("R3, R7: only the work hours change: the Standard and every zone with its own driver document get exactly that key", async () => {
  const at = open();
  assert.equal(await send(at, await at.read(), (country) => { country.rest.workHours = 10; }), "Published.");
  assert.deepEqual(writes(at), ["driver_app_config Z002", "driver_app_config Z003", "driver_app_config country=SE"]);
  assert.deepEqual(live(at, "driver_app_config:standard-SE"), stamped(driver({ drivingLimits: { ...LIMITS, maxHoursPerDay: 10 } })));
  assert.deepEqual(live(at, "driver_app_config:Z002"), stamped(driver({ drivingLimits: { ...LIMITS, restMinutes: 20, maxHoursPerDay: 10 } })), "the zone's own break length stays");
  assert.equal(at.server.live("driver_app_config:Z001"), 0, "a zone on the Standard gets no copy");
});

test("R3: the driver's share of the no-show fee and the cancel reasons are sent, each to its own key only", async () => {
  const at = open();
  await send(at, await at.read(), (country) => {
    country.noShowDriverSharePct = 70;
    country.cancelReasons.groups.driverBeforeTrip.pop();
    country.cancelReasons.groups.rider[0]!.title.en = "Plans changed";
  });
  const was = driver();
  const now = live(at, "driver_app_config:standard-SE");
  assert.deepEqual(now["waiting"], { ...(was["waiting"] as Doc), driverSharePct: 70 });
  assert.deepEqual(now["cancelReasons"], { ...(was["cancelReasons"] as Doc), driverBeforeTrip: ["rider_not_at_pickup"] });
  assert.deepEqual([now["drivingLimits"], now["pickupPay"], now["offers"]], [was["drivingLimits"], was["pickupPay"], was["offers"]]);
  assert.deepEqual(live(at, "rider_app_config:standard-SE"), stamped({ ...rider(), cancelReasons: [{ code: "plans_changed", title: "Plans changed" }, { code: "something_else", title: "Else" }] }));
  assert.deepEqual(writes(at).filter((line) => line.startsWith("rider")), ["rider_app_config Z002", "rider_app_config country=SE"]);
});

test("R4: a publish of a zone's own rules leaves the country's rules as they are on the server", async () => {
  const at = open();
  const book = await at.read();
  await send(at, { ...book, liveCountries: {} }, null, { Z002: (zone) => { zone.offerCard = { ...zone.offerCard, riderRating: !zone.offerCard.riderRating }; zone.radar.drivers += 1; } });
  const now = live(at, "driver_app_config:Z002");
  assert.deepEqual(now["drivingLimits"], { ...LIMITS, restMinutes: 20 });
  assert.equal((now["waiting"] as Doc)["driverSharePct"], 65);
  assert.deepEqual(now["cancelReasons"], driver()["cancelReasons"]);
  assert.deepEqual(now["pickupPay"], driver()["pickupPay"]);
});

test("a zone's rules and the country's in one publish both arrive", async () => {
  const at = open();
  await send(at, await at.read(), (country) => { country.rest.workHours = 10; }, { Z002: (zone) => { zone.radarApp = { ...zone.radarApp, popup: zone.radarApp.popup + 1 }; } });
  const now = live(at, "driver_app_config:Z002");
  assert.equal((now["drivingLimits"] as Doc)["maxHoursPerDay"], 10);
  assert.notDeepEqual((now["offers"] as Doc)["radarApp"], (driver()["offers"] as Doc)["radarApp"]);
  assert.equal((live(at, "driver_app_config:standard-SE")["drivingLimits"] as Doc)["maxHoursPerDay"], 10);
});

for (const [name, from, fail] of [
  ["the read fails", seed(), (method: string, path: string) => method === "GET" && path.startsWith("/admin/config/driver_app_config/history") && path.includes("country=SE")],
  ["the shape is not understood", seed({ "driver_app_config:standard-SE": { liveVersion: 1, document: driver({ drivingLimits: { maxHoursPerDay: "9" } }) } }), () => false],
] as const) {
  test(`R2: ${name}: the country's rules are unread and a change of them is refused before anything is written`, async () => {
    const at = open(from, fail);
    const book = await at.read();
    assert.deepEqual(unreadOf(book), { driver: true, rider: false });
    await assert.rejects(send(at, book, (country) => { country.rest.workHours = 11; }, { Z002: (zone) => { zone.radar.drivers += 1; } }), /Could not be read from the server/);
    assert.deepEqual(at.server.writes(), []);
  });
}

test("R2: the whole driver document cannot be read: a publish of the page's own values writes nothing", async () => {
  const at = open(seed(), (method, path) => method === "GET" && path.startsWith("/admin/config/driver_app_config"));
  await assert.rejects(at.read());
  await assert.rejects(send(at, emptyDispatchBook(), (country) => { country.rest.workHours = 11; }));
  assert.deepEqual(at.server.writes(), []);
});

test("R2: the rider document not read: the cancel reasons are unread, the work hours still go", async () => {
  const at = open(seed(), (method, path) => method === "GET" && path.startsWith("/admin/config/rider_app_config") && path.includes("country=SE"));
  const book = await at.read();
  assert.deepEqual(unreadOf(book), { driver: false, rider: true });
  await assert.rejects(send(at, book, (country) => { country.cancelReasons.groups.driverBeforeTrip.pop(); }), /Could not be read from the server/);
  assert.deepEqual(at.server.writes(), []);
  await send(at, book, (country) => { country.rest.workHours = 10; });
  assert.deepEqual(writes(at), ["driver_app_config Z002", "driver_app_config Z003", "driver_app_config country=SE"]);
});

test("R2: a zone's own document that cannot be read stops the country's publish before anything is written", async () => {
  let down = false;
  const at = open(seed(), (method, path) => down && method === "GET" && path.startsWith("/admin/config/driver_app_config") && path.includes("Z002"));
  const book = await at.read();
  down = true;
  await assert.rejects(send(at, book, (country) => { country.rest.workHours = 10; }), /Could not be read from the server/);
  assert.deepEqual(at.server.writes(), []);
});

test("R5: opening Dispatch, and a publish with no change, write nothing", async () => {
  const at = open();
  const book = await at.read();
  await at.settings.command("admin.dispatch.publish", { targetId: "dispatch rules", value: book });
  assert.deepEqual(at.server.writes(), []);
  assert.equal(unreadOf(book), undefined);
});

test("R6: a rule the server has no place for is refused, never said to be live", async () => {
  const at = open();
  const book = await at.read();
  await assert.rejects(send(at, book, (country) => { country.cancelRateLimitPct = 20; country.rest.workHours = 10; }), /cannot be saved on the server yet.*Cancel rate limit/);
  await assert.rejects(send(at, book, (country) => { country.cancelReasons.groups.driverBeforeTrip[0]!.counts = false; }), /cannot be saved on the server yet/);
  assert.deepEqual(at.server.writes(), []);
});

test("R6: a write that fails names the country's rules and the zones that were not saved", async () => {
  const at = open(seed(), (method, path, body) => method === "PUT" && path.includes("driver_app_config") && (body as { zoneId?: string }).zoneId === "Z002");
  await assert.rejects(send(at, await at.read(), (country) => { country.rest.workHours = 10; }), (error: Error) => {
    assert.match(error.message, /Not saved: Rules for all of Sweden · .+, Rules for all of Sweden · .+\./);
    return true;
  });
});

test("R6: a country publish that stopped halfway still shows the old rule after a reload, and the next one reaches every zone", async () => {
  let broken = true;
  const at = open(seed(), (method, path, body) => broken && method === "PUT" && path.includes("driver_app_config") && (body as { zoneId?: string }).zoneId === "Z003");
  const change = (country: CountryDispatch) => { country.rest.workHours = 10; };
  await assert.rejects(send(at, await at.read(), change), /Not saved/);
  broken = false;
  const book = await at.read();
  assert.equal(liveCountry(book, "SE").rest.workHours, 9);
  await send(at, book, change);
  for (const key of ["standard-SE", "Z002", "Z003"]) assert.equal((live(at, `driver_app_config:${key}`)["drivingLimits"] as Doc)["maxHoursPerDay"], 10, key);
});

test("rules another admin changed since the page was read are not written over", async () => {
  const at = open();
  const book = await at.read();
  await at.server.http.put("/admin/config/driver_app_config", { expectedVersion: 2, country: "SE", document: driver({ drivingLimits: { ...LIMITS, maxHoursPerDay: 7 } }) });
  await at.server.http.post("/admin/config/driver_app_config/publish", { expectedVersion: 3, country: "SE" });
  const before = at.server.writes().length;
  await assert.rejects(send(at, book, (country) => { country.rest.workHours = 10; }), /settings changed since you opened them/);
  assert.equal(at.server.writes().length, before);
});

test("R1, R3: the whole rest block is read back and sent key by key, only what changed", async () => {
  const block = { on: true, ...LIMITS, warnFirstMin: 50, warnLastMin: 7, blockOnline: false };
  const at = open(seed({ "driver_app_config:standard-SE": { liveVersion: 1, document: driver({ drivingLimits: block }) } }));
  const book = await at.read();
  const { rest } = liveCountry(book, "SE");
  assert.deepEqual([rest.on, rest.warnFirstMin, rest.warnLastMin, rest.blockOnline], [true, 50, 7, false]);
  await send(at, book, (country) => { country.rest.on = false; country.rest.warnFirstMin = 40; });
  assert.deepEqual(live(at, "driver_app_config:standard-SE")["drivingLimits"], { ...block, on: false, warnFirstMin: 40 });
  const again = await at.read();
  await send(at, again, (country) => { country.rest.blockOnline = true; country.rest.warnLastMin = 9; });
  assert.deepEqual(live(at, "driver_app_config:standard-SE")["drivingLimits"], { ...block, on: false, warnFirstMin: 40, blockOnline: true, warnLastMin: 9 });
});
