import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DISPATCH_KEY, emptyDispatchBook, liveCountry, liveRules, normalizeDispatchBook, publish, type CountryDispatch, type DispatchBook } from "../dispatch/rules.ts";
import { cancelReasonsDefault, type CancelReason } from "../dispatch/offers.ts";
import { dispatchDocumentOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * C9 (settings really saved), part A: a standard DRIVER cancel reason that is not in a country's published list can be
 * switched on again. A publish then changes only the lists of the driver documents: no reason titles are written, the
 * rest of every document stays, and a zone's own longer list is never cut to the country's shorter one.
 */
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const GROUPS = ["driverBeforeTrip", "driverDuringTrip", "driverNextTrip", "scheduled"] as const;
type Group = (typeof GROUPS)[number];
type Lists = Partial<Record<Group, string[]>>;
const FULL = sample("driver_app_config")["cancelReasons"] as Record<Group, string[]>;
/** A short list as live France has: two reasons before the trip, one during, one next trip, one scheduled. */
const SHORT: Record<Group, string[]> = {
  driverBeforeTrip: ["rider_not_at_pickup", "other_before_start"],
  driverDuringTrip: ["rider_behavior"],
  driverNextTrip: ["next_trip_other"],
  scheduled: ["scheduled_cannot_make_time"],
};
const driver = (lists: Lists, more: Doc = {}): Doc => {
  const doc = sample("driver_app_config");
  return { ...doc, cancelReasons: { ...(doc["cancelReasons"] as Doc), ...lists }, ...more };
};
const rider = (): Doc => sample("rider_app_config");
const rules = (id: string) => dispatchDocumentOf(liveRules(emptyDispatchBook(), id), id, null);
const FR_ZONES = ["CDG", "FR-PC", "ORY"] as const;
const SE_ZONES = ["Z001", "Z002", "Z003", "Z004", "Z005", "Z006", "Z007", "Z008", "Z009", "ARN", "BMA"] as const;

type Seed = Parameters<typeof fakeConfigServer>[0];
function seed(france: Doc = driver(SHORT), zones: Partial<Record<string, Doc>> = {}): Seed {
  return {
    "dispatch:standard-FR": { liveVersion: 1, document: rules("standard-FR") },
    "driver_app_config:standard-FR": { liveVersion: 1, document: france },
    "rider_app_config:standard-FR": { liveVersion: 1, document: rider() },
    ...Object.fromEntries(FR_ZONES.map((id) => [`driver_app_config:${id}`, { liveVersion: 2, document: zones[id] ?? driver(SHORT) }])),
    "dispatch:standard-SE": { liveVersion: 1, document: rules("standard-SE") },
    "driver_app_config:standard-SE": { liveVersion: 1, document: driver(SHORT) },
    "rider_app_config:standard-SE": { liveVersion: 1, document: rider() },
    ...Object.fromEntries(SE_ZONES.map((id) => [`driver_app_config:${id}`, { liveVersion: 2, document: zones[id] ?? driver(FULL) }])),
  };
}

function open(from: Seed = seed()) {
  const server = fakeConfigServer(from);
  const http: ConfigHttp = { json: (path) => server.http.json(path), put: (path, body) => server.http.put(path, body), post: (path, body) => server.http.post(path, body) };
  const settings = createLiveSettings(http, () => "2026-12-26T10:00:00Z");
  return { server, read: async () => normalizeDispatchBook(await settings.readSlice(DISPATCH_KEY, emptyDispatchBook())), settings };
}
type At = ReturnType<typeof open>;
async function send(at: At, country: "FR" | "SE", change: (rules: CountryDispatch) => void): Promise<string> {
  const book: DispatchBook = await at.read();
  const next = structuredClone(liveCountry(book, country));
  change(next);
  const made = publish(book, {}, { [country]: next }, [], "adm_1", "2026-12-26T10:00:00Z", "test", { direct: true });
  assert.equal(made.error, undefined);
  return String(await at.settings.command("admin.dispatch.publish", { targetId: "dispatch rules", value: made.book }));
}
const keyOf = (id: string) => `driver_app_config:${id}`;
const live = (at: At, id: string) => at.server.liveDocument(keyOf(id)) as Doc;
const listsOf = (at: At, id: string) => live(at, id)["cancelReasons"] as Record<Group, string[]>;
const writes = (at: At) => at.server.writes().filter((line) => line.startsWith("PUT")).map((line) => line.replace("PUT /admin/config/", ""));
/** The checksum of a document without its lists and the server's stamps. */
const rest = (doc: Doc) => createHash("sha256").update(JSON.stringify({ ...doc, cancelReasons: undefined, version: undefined, publishedAt: undefined })).digest("hex");
const standard = (group: Group) => cancelReasonsDefault().groups[group];
const allOn = (rules: CountryDispatch) => { for (const group of GROUPS) rules.cancelReasons.groups[group] = structuredClone(standard(group)); };
/** Switches one standard reason on in its standard place (between its standard neighbours the list holds). */
function oneOn(rules: CountryDispatch, group: Group, code: string): CancelReason {
  const order = standard(group).map((item) => item.code);
  const item = structuredClone(standard(group).find((entry) => entry.code === code)!);
  const list = rules.cancelReasons.groups[group];
  const at = list.findIndex((entry) => order.indexOf(entry.code) > order.indexOf(code));
  list.splice(at === -1 ? list.length : at, 0, item);
  return item;
}

test("C9-A 1: the panel's standard driver lists are the apps' standard lists (the contract sample, as the Swedish zones hold them)", () => {
  for (const group of GROUPS) assert.deepEqual(standard(group).map((item) => item.code), FULL[group], group);
});

test("C9-A 2, 3: France, every reason switched on: the Standard and each zone get the full list in standard order and nothing else", async () => {
  const at = open();
  const before = Object.fromEntries(["standard-FR", ...FR_ZONES].map((id) => [id, rest(at.server.liveDocument(keyOf(id)) as Doc)]));
  assert.equal(await send(at, "FR", allOn), "Published.");
  for (const id of ["standard-FR", ...FR_ZONES]) {
    assert.deepEqual(listsOf(at, id), { ...FULL, noShow: ["rider_no_show"] }, id);
    assert.equal(rest(live(at, id)), before[id], `${id}: no title and no other setting written`);
  }
});

test("C9-A 4: a document without words gets none when reasons are switched on", async () => {
  const bare = (lists: Lists) => { const doc = driver(lists); delete doc["texts"]; return doc; };
  const at = open(seed(bare(SHORT), Object.fromEntries(FR_ZONES.map((id) => [id, bare(SHORT)]))));
  await send(at, "FR", allOn);
  for (const id of ["standard-FR", ...FR_ZONES]) assert.equal(live(at, id)["texts"], undefined, id);
});

test("C9-A 5: Sweden, every reason switched on: only the Standard is sent, the 11 zones already have them", async () => {
  const at = open();
  await send(at, "SE", allOn);
  assert.deepEqual(writes(at).filter((line) => line.startsWith("driver")), ["driver_app_config country=SE"]);
  for (const id of SE_ZONES) assert.equal(at.server.live(keyOf(id)), 2, id);
});

test("C9-A 6, 7: Sweden, ONE reason switched on: every zone keeps its full list; it lands in its place in the Standard", async () => {
  const at = open();
  await send(at, "SE", (rules) => { oneOn(rules, "driverBeforeTrip", "rider_requested_cancel"); });
  for (const id of SE_ZONES) assert.deepEqual(listsOf(at, id), { ...FULL, noShow: ["rider_no_show"] }, id);
  assert.deepEqual(listsOf(at, "standard-SE").driverBeforeTrip, ["rider_requested_cancel", "rider_not_at_pickup", "other_before_start"]);
});

test("C9-A 7: one reason switched on lands in its place also in a zone whose own list is longer than the country's", async () => {
  const own = ["rider_requested_cancel", "unsafe_pickup", "other_before_start"];
  const at = open(seed(driver(SHORT), { CDG: driver({ ...SHORT, driverBeforeTrip: own }) }));
  await send(at, "FR", (rules) => { oneOn(rules, "driverBeforeTrip", "driver_emergency_before_start"); });
  assert.deepEqual(listsOf(at, "CDG").driverBeforeTrip, ["rider_requested_cancel", "unsafe_pickup", "driver_emergency_before_start", "other_before_start"]);
  assert.deepEqual(listsOf(at, "ORY").driverBeforeTrip, ["rider_not_at_pickup", "driver_emergency_before_start", "other_before_start"]);
});

test("C9-A 8: switched on and given its own French title in the same publish: only that title is written", async () => {
  const at = open();
  await send(at, "FR", (rules) => { oneOn(rules, "driverDuringTrip", "rider_requested_early_end").title.fr = "Le passager veut descendre"; });
  for (const id of ["standard-FR", ...FR_ZONES]) {
    const byLanguage = (live(at, id)["texts"] as { byLanguage: Record<string, Record<string, string>> }).byLanguage;
    const written = Object.entries(byLanguage).flatMap(([lang, words]) => Object.keys(words).filter((key) => key.startsWith("cancelReason.")).map((key) => `${lang} ${key} ${words[key]}`));
    assert.deepEqual(written, ["fr cancelReason.rider_requested_early_end Le passager veut descendre"], id);
  }
});

test("C9-A 9, 10: a reason taken off or moved in the country: a zone keeps its own other reasons and only the lists change", async () => {
  const own = [...FULL.driverBeforeTrip];
  const at = open(seed(driver(SHORT), { CDG: driver({ ...SHORT, driverBeforeTrip: own }) }));
  const before = rest(at.server.liveDocument(keyOf("CDG")) as Doc);
  await send(at, "FR", (rules) => { rules.cancelReasons.groups.driverBeforeTrip.reverse(); });
  assert.deepEqual(listsOf(at, "CDG").driverBeforeTrip, ["other_before_start", "rider_not_at_pickup", "rider_requested_cancel", "unsafe_pickup", "vehicle_issue_before_start", "driver_emergency_before_start"]);
  assert.equal(rest(live(at, "CDG")), before);
  await send(at, "FR", (rules) => { rules.cancelReasons.groups.driverBeforeTrip = rules.cancelReasons.groups.driverBeforeTrip.filter((item) => item.code !== "rider_not_at_pickup"); });
  assert.deepEqual(listsOf(at, "CDG").driverBeforeTrip, ["other_before_start", "rider_requested_cancel", "unsafe_pickup", "vehicle_issue_before_start", "driver_emergency_before_start"]);
  assert.deepEqual(listsOf(at, "ORY").driverBeforeTrip, ["other_before_start"]);
  assert.equal(rest(live(at, "CDG")), before);
});

test("C9-A 11: the last reason of a zone's own list is never taken away: the zone gets the country's list", async () => {
  const at = open(seed(driver({ ...SHORT, driverDuringTrip: ["safety_concern_on_trip", "rider_behavior"] }), { CDG: driver({ ...SHORT, driverDuringTrip: ["safety_concern_on_trip"] }) }));
  await send(at, "FR", (rules) => { rules.cancelReasons.groups.driverDuringTrip = rules.cancelReasons.groups.driverDuringTrip.filter((item) => item.code !== "safety_concern_on_trip"); });
  assert.deepEqual(listsOf(at, "CDG").driverDuringTrip, ["rider_behavior"]);
  assert.deepEqual(listsOf(at, "ORY").driverDuringTrip, ["rider_behavior"]);
});

test("C9-A 12: a reason the admin made himself still sends its words in every language", async () => {
  const at = open();
  await send(at, "FR", (rules) => { rules.cancelReasons.groups.scheduled.push({ code: "driver_custom_a3", title: { en: "Flat tyre", fr: "Pneu crevé" }, subtitle: {}, counts: true }); });
  const byLanguage = (live(at, "standard-FR")["texts"] as { byLanguage: Record<string, Record<string, string>> }).byLanguage;
  assert.deepEqual(["en", "sv", "fr", "ar"].map((lang) => byLanguage[lang]?.["cancelReason.driver_custom_a3"]), ["Flat tyre", "Flat tyre", "Pneu crevé", "Flat tyre"]);
  assert.ok(listsOf(at, "standard-FR").scheduled.includes("driver_custom_a3"));
});

test("C9-A 13, 14: a zone with another driver setting saved but not published is refused and nothing is written", async () => {
  for (const draft of [driver(SHORT, { drivingLimits: { maxHoursPerDay: 1 } }), driver({ ...SHORT, driverBeforeTrip: [...FULL.driverBeforeTrip] }, { drivingLimits: { maxHoursPerDay: 1 } })]) {
    const at = open();
    await at.read();
    await at.server.http.put("/admin/config/driver_app_config", { expectedVersion: 3, zoneId: "ORY", document: draft });
    const before = at.server.writes().length;
    await assert.rejects(send(at, "FR", (rules) => { rules.cancelReasons.groups.driverBeforeTrip = structuredClone(standard("driverBeforeTrip")); }), /Orly/);
    assert.equal(at.server.writes().length, before, "nothing written");
    assert.deepEqual(listsOf(at, "ORY").driverBeforeTrip, SHORT.driverBeforeTrip);
  }
});

test("C9-A 15: a zone whose saved draft is exactly this change is published", async () => {
  const at = open();
  await at.read();
  await at.server.http.put("/admin/config/driver_app_config", { expectedVersion: 3, zoneId: "ORY", document: driver({ ...SHORT, driverBeforeTrip: [...FULL.driverBeforeTrip] }) });
  assert.equal(await send(at, "FR", (rules) => { rules.cancelReasons.groups.driverBeforeTrip = structuredClone(standard("driverBeforeTrip")); }), "Published.");
  assert.deepEqual(listsOf(at, "ORY").driverBeforeTrip, FULL.driverBeforeTrip);
});
