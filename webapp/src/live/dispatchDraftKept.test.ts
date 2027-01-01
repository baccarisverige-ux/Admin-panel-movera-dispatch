import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DISPATCH_KEY, draftRules, emptyDispatchBook, liveRules, normalizeDispatchBook, publish, saveDraft } from "../dispatch/rules.ts";
import { dispatchDocumentOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { fakeConfigServer } from "./fakeConfigServer.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * DEEP-ADMIN-DISPATCH-DRAFT-GOES-LIVE: a Dispatch publish makes live exactly what its confirm list named. A draft a
 * colleague saved after the page was opened is neither published nor written over: the publish is refused with the
 * existing text. A draft saved before is on the page as a draft, and every value of it is named.
 */
const NOW = "2026-12-31T10:00:00Z";
const CHANGED = /The settings changed since you opened them/;
const OTHER_DRAFT = /other app settings are saved but not published/;
const STANDARD = "standard-SE";
type Book = ReturnType<typeof emptyDispatchBook>;
type Zone = ReturnType<typeof liveRules>;
type Edit = (zone: Zone) => void;
type Server = ReturnType<typeof fakeConfigServer>;
type Settings = ReturnType<typeof createLiveSettings>;
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const rulesDoc = (id: string): Doc => ({ ...dispatchDocumentOf(liveRules(emptyDispatchBook(), id), id, null), madeLater: { on: true } });
const appDoc = (name: string, id: string): Doc => ({ ...sample(name), zoneId: id });
/** What the zone's live number and its draft's number are: they count apart on the server. */
const start = (ids: readonly string[] = ["Z001"], liveVersion = 1, draftVersion = liveVersion + 1, older = false) => fakeConfigServer(Object.fromEntries(ids.flatMap((id) => [
  [`dispatch:${id}`, { liveVersion, draftVersion, document: rulesDoc(id) }],
  [`driver_app_config:${id}`, { liveVersion: 1, document: appDoc("driver_app_config", id) }],
  [`rider_app_config:${id}`, { liveVersion: 1, document: appDoc("rider_app_config", id) }],
])), older ? { liveDocument: false } : {});
const page = (http: ConfigHttp): Settings => createLiveSettings(http, () => NOW);
const open = async (settings: Settings): Promise<Book> => normalizeDispatchBook(await settings.readSlice(DISPATCH_KEY, emptyDispatchBook()));
/** Time passes for the page's 10 s read window. */
async function later<T>(run: () => Promise<T>): Promise<T> {
  const at = Date.now() + 30_000;
  const now = mock.method(Date, "now", () => at);
  try { return await run(); } finally { now.mock.restore(); }
}
const edited = (book: Book, edits: Record<string, Edit>) => Object.fromEntries(Object.entries(edits).map(([id, edit]) => { const zone = structuredClone(draftRules(book, id)); edit(zone); return [id, zone]; }));
/** The page's own publish: every chosen zone with its draft and edits; `lines` is what the admin confirmed. */
function confirmed(book: Book, edits: Record<string, Edit>, ids: readonly string[] = Object.keys(edits)) {
  const made = publish(book, { ...Object.fromEntries(ids.map((id) => [id, draftRules(book, id)])), ...edited(book, edits) }, {}, ids, "adm_1", NOW, "test", { direct: true });
  assert.equal(made.error, undefined);
  return { value: made.book, lines: made.book.versions[0]!.lines };
}
const publishes = async (settings: Settings, value: Book) => String(await settings.command("admin.dispatch.publish", { targetId: "dispatch rules", value }));
const savesDraft = async (settings: Settings, book: Book, edits: Record<string, Edit>) => String(await settings.command("admin.dispatch.saveDraft", { targetId: "dispatch rules", scope: Object.keys(edits).join(","), value: saveDraft(book, edited(book, edits), {}) }));
const scope = (id: string) => (id === STANDARD ? { country: "SE" } : { zoneId: id });
const query = (id: string) => (id === STANDARD ? "country=SE" : `zoneId=${id}`);
const draftOf = async (server: Server, id: string, doc = "dispatch") => (await server.http.json<{ version: number; document: Doc }>(`/admin/config/${doc}?${query(id)}`));
/** A colleague's draft of any document, straight on the server. */
async function colleagueDraft(server: Server, id: string, change: (doc: Doc) => Doc, doc = "dispatch") {
  const row = await draftOf(server, id, doc);
  await server.http.put(`/admin/config/${doc}`, { expectedVersion: row.version, ...scope(id), document: change(row.document) });
}
const colleaguePublishes = async (server: Server, id: string, change: (doc: Doc) => Doc, doc = "dispatch") => {
  await colleagueDraft(server, id, change, doc);
  await server.http.post(`/admin/config/${doc}/publish`, { expectedVersion: (await draftOf(server, id, doc)).version, ...scope(id) });
};
const part = (doc: Doc | null, name: string) => (doc ?? {})[name] as Doc;
const live = (server: Server, id: string, doc = "dispatch") => server.liveDocument(`${doc}:${id}`);
const setIn = (name: string, values: Doc) => (doc: Doc): Doc => ({ ...doc, [name]: { ...part(doc, name), ...values } });
const oneSecond: Edit = (zone) => { zone.exclusive.seconds += 1; };
const oneDriver: Edit = (zone) => { zone.radar.drivers = 1; };

test("a colleague's draft saved after the page was opened: refused, nothing live, the draft is still there and can be published", async () => {
  const server = start();
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  assert.match(await savesDraft(b, bBook, { Z001: oneDriver }), /not live until you publish/);
  const [before, draft, writes] = [live(server, "Z001"), await draftOf(server, "Z001"), server.writes().length];
  const press = confirmed(aBook, { Z001: oneSecond });
  for (let i = 0; i < 2; i += 1) await assert.rejects(later(() => publishes(a, press.value)), CHANGED);
  assert.deepEqual(live(server, "Z001"), before);
  assert.deepEqual(await draftOf(server, "Z001"), draft);
  assert.equal(server.writes().length, writes, "nothing is sent, not the zone's app settings either");
  // After a reload the draft is on this admin's page, and the list names all of it.
  const again = await later(() => open(a));
  const both = confirmed(again, { Z001: oneSecond });
  assert.deepEqual(both.lines, ["Norrmalm: Radar drivers: 5 → 1", "Norrmalm: Exclusive time to accept: 15 → 16"]);
  await later(() => publishes(a, both.value));
  assert.deepEqual([part(live(server, "Z001"), "radar")["drivers"], part(live(server, "Z001"), "exclusive")["seconds"]], [1, 16]);
});

for (const [name, id, liveVersion, draftVersion, older] of [
  ["a zone, live number below the draft's", "Z001", 1, 2, false],
  ["a zone, live number above the draft's", "Z001", 9, 3, false],
  ["a country Standard", STANDARD, 1, 2, false],
  ["a zone on a server that does not say what is live", "Z001", 9, 3, true],
] as const) {
  test(`a draft saved before the page was opened, ${name}: shown as a draft, and every value that goes live is named`, async () => {
    const server = start([id], liveVersion, draftVersion, older);
    await colleagueDraft(server, id, setIn("radar", { drivers: 1 }));
    const a = page(server.http);
    const book = await open(a);
    assert.equal(liveRules(book, id).radar.drivers, 5, "what is live");
    assert.equal(draftRules(book, id).radar.drivers, 1, "the draft");
    const press = confirmed(book, { [id]: oneSecond });
    assert.deepEqual(press.lines.map((line) => line.slice(line.indexOf(": ") + 2)), ["Radar drivers: 5 → 1", "Exclusive time to accept: 15 → 16"]);
    await later(() => publishes(a, press.value));
    assert.deepEqual([part(live(server, id), "radar")["drivers"], part(live(server, id), "exclusive")["seconds"]], [1, 16]);
    assert.deepEqual(live(server, id)!["madeLater"], { on: true });
  });
}

test("a zone on the Standard with a saved draft of its own: the Standard's rules are shown as live, the draft as a draft", async () => {
  const server = start([STANDARD]);
  await server.http.put("/admin/config/dispatch", { expectedVersion: 1, zoneId: "Z001", document: setIn("radar", { drivers: 1 })(rulesDoc("Z001")) });
  const a = page(server.http);
  const book = await open(a);
  assert.deepEqual([liveRules(book, "Z001").radar.drivers, draftRules(book, "Z001").radar.drivers], [5, 1]);
  const press = confirmed(book, { Z001: oneSecond });
  assert.equal(press.lines.length, 2);
  await later(() => publishes(a, press.value));
  assert.deepEqual([part(live(server, "Z001"), "radar")["drivers"], part(live(server, "Z001"), "exclusive")["seconds"]], [1, 16]);
});

/** The draft of a newer admin page: values this page does not know, beside one it does. */
const UNKNOWN: Record<string, (doc: Doc) => Doc> = {
  "a whole part": (doc) => ({ ...doc, madeLater: { on: false } }),
  "a new part": (doc) => ({ ...doc, madeEvenLater: { on: false } }),
  "a field of a part the page shows": setIn("radar", { drivers: 1, madeLater: 3 }),
  "a field of a waiting step": (doc) => ({ ...doc, waiting: (doc["waiting"] as Doc[]).map((step, i) => (i ? step : { ...step, madeLater: true })) }),
};
for (const [what, change] of Object.entries(UNKNOWN)) {
  test(`a draft saved before the page was opened holds a value the page cannot name (${what}): publish is refused, nothing is written`, async () => {
    for (const older of [false, true]) {
      const server = start(["Z001"], 9, 3, older);
      await colleagueDraft(server, "Z001", change);
      const a = page(server.http);
      const press = confirmed(await open(a), { Z001: oneSecond });
      const [before, draft, writes] = [live(server, "Z001"), await draftOf(server, "Z001"), server.writes().length];
      for (let i = 0; i < 2; i += 1) await assert.rejects(later(() => publishes(a, press.value)), CHANGED);
      assert.deepEqual([live(server, "Z001"), await draftOf(server, "Z001"), server.writes().length], [before, draft, writes]);
    }
  });

  test(`Save draft over such a draft (${what}) carries the value, and the publish after it is refused`, async () => {
    const server = start();
    await colleagueDraft(server, "Z001", change);
    const a = page(server.http);
    const book = await open(a);
    const waiting = (await draftOf(server, "Z001")).document;
    await savesDraft(a, book, { Z001: oneSecond });
    assert.deepEqual((await draftOf(server, "Z001")).document, setIn("exclusive", { seconds: 16 })(waiting));
    const writes = server.writes().length;
    await assert.rejects(later(() => publishes(a, confirmed(book, { Z001: oneSecond }).value)), CHANGED);
    assert.equal(server.writes().length, writes);
  });
}

test("a draft the page can name in full is published, whatever is in it", async () => {
  const all: Edit = (zone) => {
    oneDriver(zone);
    zone.radar.steps = [1, 2];
    zone.start = { mode: "radar", nearKm: 3 };
    zone.limits.maxPickupKm = 12;
    zone.limits.farReachKm += 1;
    zone.neighbours.afterStep = 2;
    zone.waiting = zone.waiting.slice(1).map((step) => ({ ...step, afterMin: step.afterMin + 1 }));
    zone.searchStopAfterMin += 1;
    zone.noDriverNearby = { ...zone.noDriverNearby, afterSec: zone.noDriverNearby.afterSec + 1 };
    zone.favourite.maxKm = 9;
  };
  for (const id of ["Z001", STANDARD]) {
    const server = start([id]);
    const b = page(server.http);
    await savesDraft(b, await open(b), { [id]: all });
    const draft = (await draftOf(server, id)).document;
    const a = page(server.http);
    const book = await open(a);
    await later(() => publishes(a, confirmed(book, { [id]: oneSecond }).value));
    const [now, want] = [live(server, id)!, setIn("exclusive", { seconds: 16 })(draft)];
    assert.deepEqual({ ...now, version: 0 }, { ...want, version: 0 });
  }
});

test("the server answers a draft's keys in another order: still the same values", async () => {
  const turned = (value: unknown): unknown => (Array.isArray(value) ? value.map(turned) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, turned(item)])) : value);
  const server = start();
  await colleagueDraft(server, "Z001", (doc) => turned({ ...setIn("radar", { drivers: 1 })(doc), madeLater: { on: true, more: { a: 1, b: 2 } } }) as Doc);
  await server.http.post("/admin/config/dispatch/publish", { expectedVersion: (await draftOf(server, "Z001")).version, zoneId: "Z001" });
  await colleagueDraft(server, "Z001", (doc) => turned(setIn("favourite", { maxKm: 9 })(doc)) as Doc);
  const a = page(server.http);
  const book = await open(a);
  await later(() => publishes(a, confirmed(book, { Z001: oneSecond }).value));
  assert.deepEqual([part(live(server, "Z001"), "favourite")["maxKm"], part(live(server, "Z001"), "exclusive")["seconds"]], [9, 16]);
});

/** A zone with two published versions, so its History has one to undo. */
async function twoVersions(): Promise<Server> {
  const server = start(["Z001"], 1, 2);
  await colleaguePublishes(server, "Z001", setIn("favourite", { maxKm: 6 }));
  return server;
}
const undoes = async (settings: Settings, book: Book) => String(await settings.command("admin.dispatch.undo", { targetId: `version ${book.versions[0]!.rev}`, scope: "Z001", value: book }));
const standardDocs = { docs: ["dispatch", "driver_app_config", "rider_app_config"] };
const backToStandard = async (settings: Settings) => String(await settings.command("admin.config.useStandard", { targetId: "Z001", scope: "SE", value: standardDocs }));
const ownAndStandard = async () => start(["Z001", STANDARD]);

for (const [name, make, press] of [
  ["Undo", twoVersions, undoes],
  ["Back to the Standard", ownAndStandard, (settings: Settings) => backToStandard(settings)],
] as const) {
  test(`${name}: a colleague's draft saved after the page was opened: refused, nothing written, the draft is still there`, async () => {
    const server = await make();
    const a = page(server.http);
    const book = await open(a);
    await colleagueDraft(server, "Z001", setIn("radar", { drivers: 1 }));
    const [before, draft, writes] = [live(server, "Z001"), await draftOf(server, "Z001"), server.writes().length];
    for (let i = 0; i < 2; i += 1) await assert.rejects(later(() => press(a, book)), CHANGED);
    assert.deepEqual([live(server, "Z001"), await draftOf(server, "Z001"), server.writes().length], [before, draft, writes]);
  });

  test(`${name}: a draft with a value the page cannot name: refused, nothing written`, async () => {
    for (const change of Object.values(UNKNOWN)) {
      const server = await make();
      await colleagueDraft(server, "Z001", change);
      const a = page(server.http);
      const book = await open(a);
      const [draft, writes] = [await draftOf(server, "Z001"), server.writes().length];
      await assert.rejects(later(() => press(a, book)), CHANGED);
      assert.deepEqual([await draftOf(server, "Z001"), server.writes().length], [draft, writes]);
    }
  });

  test(`${name}: no draft, a draft the page showed, or this page's own: as today`, async () => {
    for (const when of ["none", "shown", "own"]) {
      const server = await make();
      if (when === "shown") await colleagueDraft(server, "Z001", setIn("radar", { drivers: 1 }));
      const a = page(server.http);
      const book = await open(a);
      if (when === "own") await savesDraft(a, book, { Z001: oneDriver });
      const was = server.live("dispatch:Z001");
      await later(() => press(a, book));
      if (name === "Undo") assert.deepEqual([server.live("dispatch:Z001"), part(live(server, "Z001"), "favourite")["maxKm"]], [was + 1, 4], when);
      else assert.deepEqual([server.live("dispatch:Z001"), server.live("driver_app_config:Z001"), server.live("rider_app_config:Z001")], [0, 0, 0], when);
    }
  });
}

test("Back to the Standard: a colleague's draft of the zone's app settings is not lost either, and nothing is written", async () => {
  for (const doc of ["driver_app_config", "rider_app_config"]) {
    const server = await ownAndStandard();
    const a = page(server.http);
    await open(a);
    await colleagueDraft(server, "Z001", (now) => ({ ...now, paymentMethods: ["card"] }), doc);
    const [draft, writes] = [await draftOf(server, "Z001", doc), server.writes().length];
    await assert.rejects(later(() => backToStandard(a)), CHANGED, doc);
    assert.deepEqual([await draftOf(server, "Z001", doc), server.writes().length], [draft, writes]);
  }
});

test("Back to the Standard: a rider app draft from before the page was opened is on no line of the page: refused; a driver app draft is on its line: as today", async () => {
  const server = await ownAndStandard();
  await colleagueDraft(server, "Z001", (now) => ({ ...now, paymentMethods: ["card"] }), "rider_app_config");
  const a = page(server.http);
  await open(a);
  const writes = server.writes().length;
  await assert.rejects(later(() => backToStandard(a)), OTHER_DRAFT);
  assert.equal(server.writes().length, writes);

  const shown = await ownAndStandard();
  await colleagueDraft(shown, "Z001", (now) => ({ ...now, paymentMethods: ["card"] }), "driver_app_config");
  const b = page(shown.http);
  await open(b);
  await later(() => backToStandard(b));
  assert.equal(shown.live("dispatch:Z001"), 0);
});

test("a colleague published another value since: both are live; the same value: refused, nothing written", async () => {
  const server = start();
  const a = page(server.http);
  const book = await open(a);
  await colleaguePublishes(server, "Z001", (doc) => ({ ...setIn("radar", { drivers: 1 })(doc), madeLater: { on: false } }));
  await later(() => publishes(a, confirmed(book, { Z001: oneSecond }).value));
  assert.deepEqual([part(live(server, "Z001"), "radar")["drivers"], part(live(server, "Z001"), "exclusive")["seconds"], live(server, "Z001")!["madeLater"]], [1, 16, { on: false }]);

  const again = await later(() => open(a));
  await colleaguePublishes(server, "Z001", setIn("exclusive", { seconds: 40 }));
  const writes = server.writes().length;
  await assert.rejects(later(() => later(() => publishes(a, confirmed(again, { Z001: oneSecond }).value))), CHANGED);
  assert.equal(part(live(server, "Z001"), "exclusive")["seconds"], 40);
  assert.equal(server.writes().length, writes);
});

test("two zones in one press, a newer draft in the second: nothing is written in the first either", async () => {
  const server = start(["Z001", "Z002"]);
  const a = page(server.http);
  const book = await open(a);
  await colleagueDraft(server, "Z002", setIn("radar", { drivers: 1 }));
  const writes = server.writes().length;
  await assert.rejects(later(() => publishes(a, confirmed(book, { Z001: oneSecond, Z002: oneSecond }).value)), CHANGED);
  assert.equal(server.writes().length, writes);
});

test("app settings written with Dispatch: a colleague's newer published value stays, the same value is refused, an unpublished draft is neither published nor lost", async () => {
  const stops: Edit = (zone) => { zone.stops.on = true; zone.stops.max = 4; };
  const booking = (server: Server) => part(live(server, "Z001", "rider_app_config"), "booking");
  const other = start();
  const a = page(other.http);
  const aBook = await open(a);
  await colleaguePublishes(other, "Z001", (doc) => ({ ...setIn("booking", { bookingHorizonDays: 3 })(doc), paymentMethods: ["card"] }), "rider_app_config");
  await later(() => publishes(a, confirmed(aBook, { Z001: stops }).value));
  assert.deepEqual([booking(other)["maxStops"], booking(other)["bookingHorizonDays"], live(other, "Z001", "rider_app_config")!["paymentMethods"]], [4, 3, ["card"]]);

  const both = start();
  const b = page(both.http);
  const bBook = await open(b);
  await colleaguePublishes(both, "Z001", setIn("booking", { maxStops: 5 }), "rider_app_config");
  const sent = both.writes().length;
  await assert.rejects(later(() => publishes(b, confirmed(bBook, { Z001: stops }).value)), CHANGED);
  assert.deepEqual([booking(both)["maxStops"], both.writes().length], [5, sent]);

  for (const doc of ["rider_app_config", "driver_app_config"]) for (const when of ["before", "after"]) {
    const waiting = start();
    const c = page(waiting.http);
    const draft = () => colleagueDraft(waiting, "Z001", (now) => ({ ...now, offers: { ...part(now, "offers"), colleague: true }, paymentMethods: ["card"] }), doc);
    if (when === "before") await draft();
    const cBook = await open(c);
    if (when === "after") await draft();
    const kept = await draftOf(waiting, "Z001", doc);
    const writes = waiting.writes().length;
    await assert.rejects(later(() => publishes(c, confirmed(cBook, { Z001: (zone) => { stops(zone); oneSecond(zone); } }).value)), OTHER_DRAFT);
    assert.equal(waiting.writes().length, writes, `${doc} ${when}: nothing is written`);
    // A rule that is not in that document does not need it: it goes live and the draft stays a draft.
    await later(() => publishes(c, confirmed(cBook, { Z001: (zone) => { zone.favourite.maxKm = 7; } }).value));
    assert.equal(part(live(waiting, "Z001"), "favourite")["maxKm"], 7);
    assert.deepEqual(await draftOf(waiting, "Z001", doc), kept, `${doc} ${when}: the draft stays`);
  }
});

test("a driver app draft is not shown as live", async () => {
  const server = start();
  const was = liveRules(await open(page(server.http)), "Z001").pickupPin.required;
  await colleagueDraft(server, "Z001", setIn("pickupPin", { required: !was }), "driver_app_config");
  assert.equal(liveRules(await open(page(server.http)), "Z001").pickupPin.required, was);
});

test("Save draft over a colleague's newer draft keeps the colleague's values; the same value is refused and that draft stays", async () => {
  const server = start();
  const [a, b] = [page(server.http), page(server.http)];
  const [aBook, bBook] = [await open(a), await open(b)];
  await savesDraft(b, bBook, { Z001: oneDriver });
  await later(() => savesDraft(a, aBook, { Z001: oneSecond }));
  const draft = (await draftOf(server, "Z001")).document;
  assert.deepEqual([part(draft, "radar")["drivers"], part(draft, "exclusive")["seconds"]], [1, 16]);
  const writes = server.writes().length;
  await assert.rejects(later(() => savesDraft(a, aBook, { Z001: (zone) => { zone.radar.drivers = 2; } })), CHANGED);
  assert.equal(server.writes().length, writes);
});

test("the admin's own saved draft is published by the same page, also before it read the server again", async () => {
  const server = start();
  const a = page(server.http);
  const book = await open(a);
  await savesDraft(a, book, { Z001: oneDriver });
  await later(() => publishes(a, confirmed(book, { Z001: oneDriver }).value));
  assert.equal(part(live(server, "Z001"), "radar")["drivers"], 1);
});

test("an answer is lost: the second press finishes the same publish, with one new live version", async () => {
  for (const [method, path, when] of [["put", "/admin/config/dispatch", "before"], ["put", "/admin/config/dispatch", "after"], ["post", "/admin/config/dispatch/publish", "before"], ["post", "/admin/config/dispatch/publish", "after"], ["post", "/admin/config/rider_app_config/publish", "after"]] as const) {
    const server = start();
    let lose = true;
    const call = (name: "put" | "post") => async <T,>(to: string, body: unknown, key?: string): Promise<T> => {
      const hit = lose && name === method && to === path;
      if (hit) lose = false;
      if (hit && when === "before") throw new TypeError("Failed to fetch");
      const answer = await server.http[name]<T>(to, body, key);
      if (hit) throw new TypeError("Failed to fetch");
      return answer;
    };
    const a = page({ ...server.http, put: call("put"), post: call("post") });
    const book = await open(a);
    const press = confirmed(book, { Z001: (zone) => { oneSecond(zone); zone.stops.on = true; zone.stops.max = 4; } });
    await assert.rejects(publishes(a, press.value));
    assert.equal(await later(() => publishes(a, press.value)), "Published.");
    assert.deepEqual([server.live("dispatch:Z001"), server.live("rider_app_config:Z001")], [2, 2], `${method} ${path} ${when}`);
    assert.deepEqual([part(live(server, "Z001"), "exclusive")["seconds"], part(live(server, "Z001", "rider_app_config"), "booking")["maxStops"]], [16, 4]);
  }
});

test("the Standard and a zone on it with other rules in one press: each gets what its lines say", async () => {
  const server = start([STANDARD]);
  const a = page(server.http);
  const book = await open(a);
  await later(() => publishes(a, confirmed(book, { [STANDARD]: (zone) => { zone.exclusive.seconds = 20; }, Z001: (zone) => { zone.exclusive.seconds = 30; } }).value));
  assert.deepEqual([STANDARD, "Z001"].map((id) => part(live(server, id), "exclusive")["seconds"]), [20, 30]);
  assert.equal(part(live(server, "Z001"), "radar")["drivers"], 5);
});
