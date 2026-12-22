import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { dispatchDocumentOf, rulesOfDispatch, type ConfigHttp } from "../live/configDocs.ts";
import { createLiveSettings } from "../live/liveSettings.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { REOFFER_DEFAULT, REOFFER_RANGES, REOFFER_SERVER_OLD, reofferWarnings, type ReofferRules } from "./reoffer.ts";
import { applyPreset, changeLines, copyParts, emptyDispatchBook, liveRules, presetFrom, publish, zoneDefault, zoneIssues, type DispatchBook, type ZoneDispatch } from "./rules.ts";

/**
 * Job 34, "Coming back to a driver", admin part (contract v0.18.241, contract.json#dispatchReoffer; owner 2026-11-30
 * "Yes, build"): DispatchDocument.reoffer per zone. Untouched = not sent, the rounds stay as they are.
 */
type Doc = Record<string, unknown>;
const NOW = "2026-12-22T10:00:00Z";
const SPEC = contract.dispatchReoffer;
const OLDER = ["0.18.233", "0.18.240", null, "new"];
const CHANGES: Partial<ReofferRules>[] = [{ afterExclusive: false }, { afterRadar: false }, { as: "exclusive" }, { as: "radar" }, { othersFirst: { on: true, drivers: 4 } }, { waitSeconds: 600 }];
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const zoneWith = (patch: Partial<ReofferRules>, zone: ZoneDispatch = zoneDefault("Z002")): ZoneDispatch => ({ ...zone, reoffer: { ...zone.reoffer, ...patch } });
const read = (reoffer: unknown) => rulesOfDispatch({ reoffer }, null, zoneDefault("Z002")).reoffer;

/** A server that keeps what it gets, for Sweden's Standard and the zones Z001 and Z002. */
function keepingServer(version: string | null, stored: Record<string, unknown> = {}) {
  const docs = new Map<string, { version: number; liveVersion: number; usesStandard: boolean; document: Doc }>();
  for (const id of ["standard-SE", "Z001", "Z002"]) for (const name of ["dispatch", "rider_app_config", "driver_app_config"]) {
    const document: Doc = { ...sample(name === "dispatch" ? "dispatch_document" : name), zoneId: id };
    if (name === "dispatch" && id in stored) document["reoffer"] = stored[id];
    docs.set(`${name}:${id}`, { version: 3, liveVersion: 2, usesStandard: false, document });
  }
  const writes: { path: string; body: Doc }[] = [];
  const at = (path: string, body: Doc = {}) => {
    const url = new URL(path, "http://x");
    const pick = (key: string) => (url.searchParams.get(key) ?? body[key]) as string | undefined;
    return docs.get(`${url.pathname.split("/")[3]}:${pick("zoneId") ?? `standard-${pick("country")}`}`);
  };
  const http = {
    json: async <T,>(path: string) => {
      if (path.startsWith("/admin/dispatch/")) return { items: [] } as T; // presets, groups, radar zones, events: none yet
      const entry = at(path);
      if (path.includes("/history")) return { items: entry ? [{ version: entry.liveVersion, publishedAt: NOW, action: "publish", document: entry.document }] : [] } as T;
      if (!entry) throw Object.assign(new Error("none"), { status: 404, reason: "zone_not_found" });
      return structuredClone(entry) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      writes.push({ path, body: body as Doc });
      const entry = at(path, body as Doc);
      if (entry) { entry.version += 1; entry.document = structuredClone((body as { document: Doc }).document); }
      return structuredClone(entry ?? { version: 1 }) as T;
    },
    post: async <T,>(path: string, body: unknown) => { writes.push({ path, body: body as Doc }); return { version: 9 } as T; },
    serverContract: async () => version,
  } as ConfigHttp;
  return { http, writes, stored: (id: string) => docs.get(`dispatch:${id}`)!.document["reoffer"] };
}
type Server = ReturnType<typeof keepingServer>;

async function open(server: Server) {
  const settings = createLiveSettings(server.http, () => NOW);
  return { settings, book: (await settings.readSlice("dispatchRules", emptyDispatchBook())) as DispatchBook };
}
/** The admin opens the page, changes the zone, and presses Publish. */
async function save(server: Server, change: (zone: ZoneDispatch) => ZoneDispatch, id = "Z002") {
  const { settings, book } = await open(server);
  const next = publish(book, { [id]: change(liveRules(book, id)) }, {}, [id], "nora", NOW, "", { direct: true });
  if (next.error) throw new Error(next.error);
  return settings.command("admin.dispatch.publish", { targetId: "dispatch", value: next.book });
}
async function saveDraft(server: Server, change: (zone: ZoneDispatch) => ZoneDispatch, id = "Z002") {
  const { settings, book } = await open(server);
  return settings.command("admin.dispatch.saveDraft", { targetId: "dispatch draft", value: { ...book, draft: { [id]: change(liveRules(book, id)) } } });
}

test("the start values and the limits are the contract's", () => {
  assert.deepEqual(REOFFER_DEFAULT, SPEC.defaults);
  assert.deepEqual(REOFFER_DEFAULT, { afterExclusive: true, afterRadar: true, as: "either", othersFirst: { on: false, drivers: 2 }, waitSeconds: 0 });
  assert.deepEqual(REOFFER_RANGES, SPEC.ranges);
  assert.deepEqual(REOFFER_RANGES, { othersFirstDrivers: [1, 10], waitSeconds: [0, 600] });
  assert.deepEqual(zoneDefault("Z001").reoffer, SPEC.defaults);
});

test("a stored value is read as the server reads it: a field left out or wrong is its start value", () => {
  assert.deepEqual(read(undefined), REOFFER_DEFAULT);
  assert.deepEqual(read({ afterRadar: false }), { ...REOFFER_DEFAULT, afterRadar: false });
  assert.deepEqual(read({ afterExclusive: false, as: "radar", othersFirst: { on: true, drivers: 7 }, waitSeconds: 45 }), { afterExclusive: false, afterRadar: true, as: "radar", othersFirst: { on: true, drivers: 7 }, waitSeconds: 45 });
  for (const bad of [null, "x", { as: "both" }, { waitSeconds: 601 }, { waitSeconds: 1.5 }, { othersFirst: { on: true, drivers: 11 } }, { othersFirst: "on" }]) {
    const got = read(bad);
    assert.equal(got.as, "either", JSON.stringify(bad));
    assert.equal(got.waitSeconds, 0, JSON.stringify(bad));
    assert.equal(got.othersFirst.drivers, 2, JSON.stringify(bad));
  }
});

test("a zone with nothing saved never shows what the page showed before", () => {
  assert.deepEqual(rulesOfDispatch({}, null, zoneWith({ as: "radar", waitSeconds: 90 })).reoffer, REOFFER_DEFAULT);
});

test("untouched = not sent, also on a new document; put back to the start values on a zone that has one = sent", () => {
  assert.equal("reoffer" in dispatchDocumentOf(zoneDefault("Z001"), "Z001", null), false);
  assert.equal("reoffer" in dispatchDocumentOf(zoneDefault("Z001"), "Z001", {}), false);
  assert.deepEqual(dispatchDocumentOf(zoneWith({ waitSeconds: 30 }), "Z001", {})["reoffer"], { ...REOFFER_DEFAULT, waitSeconds: 30 });
  assert.deepEqual(dispatchDocumentOf(zoneDefault("Z001"), "Z001", { reoffer: { as: "radar" } })["reoffer"], REOFFER_DEFAULT);
});

test("every field is published and comes back after a reload; no other zone is written", async () => {
  for (const patch of CHANGES) {
    const server = keepingServer("0.18.241");
    await save(server, (zone) => zoneWith(patch, zone));
    assert.deepEqual(server.stored("Z002"), { ...REOFFER_DEFAULT, ...patch }, JSON.stringify(patch));
    assert.deepEqual(liveRules((await open(server)).book, "Z002").reoffer, { ...REOFFER_DEFAULT, ...patch });
    assert.equal(server.stored("Z001"), undefined);
    assert.equal(server.stored("standard-SE"), undefined);
  }
});

test("the country's Standard can have it too", async () => {
  const server = keepingServer("0.18.244");
  await save(server, (zone) => zoneWith({ afterRadar: false }, zone), "standard-SE");
  assert.deepEqual(server.stored("standard-SE"), { ...REOFFER_DEFAULT, afterRadar: false });
  assert.equal(server.stored("Z002"), undefined);
});

test("put back to the start values: they are written, so the old value does not stay on the server", async () => {
  const server = keepingServer("0.18.241", { Z002: { ...REOFFER_DEFAULT, as: "radar", waitSeconds: 90 } });
  await save(server, (zone) => ({ ...zone, reoffer: structuredClone(REOFFER_DEFAULT) }));
  assert.deepEqual(server.stored("Z002"), REOFFER_DEFAULT);
});

test("another change keeps a saved value exactly as it is, and adds none where there is none", async () => {
  const stored = { afterRadar: false, later: "a field of a newer contract" };
  const server = keepingServer("0.18.233", { Z002: stored });
  await save(server, (zone) => ({ ...zone, exclusive: { ...zone.exclusive, drivers: 7 } }));
  assert.deepEqual(server.stored("Z002"), stored);
  await save(server, (zone) => ({ ...zone, exclusive: { ...zone.exclusive, drivers: 7 } }), "Z001");
  assert.equal(server.stored("Z001"), undefined);
});

test("an older server gets nothing, on Publish and on Save draft, and the page says why", async () => {
  for (const version of OLDER) for (const patch of CHANGES) {
    const server = keepingServer(version);
    await assert.rejects(save(server, (zone) => zoneWith(patch, zone)), (error: Error) => error.message === REOFFER_SERVER_OLD, `publish ${version}`);
    await assert.rejects(saveDraft(server, (zone) => zoneWith(patch, zone)), (error: Error) => error.message === REOFFER_SERVER_OLD, `draft ${version}`);
    assert.deepEqual(server.writes, [], `nothing written, ${version}`);
  }
});

test("Save draft on a new server keeps it; a draft without this change is not refused by an older one", async () => {
  const server = keepingServer("0.18.241");
  await saveDraft(server, (zone) => zoneWith({ waitSeconds: 30 }, zone));
  assert.deepEqual(server.stored("Z002"), { ...REOFFER_DEFAULT, waitSeconds: 30 });
  const older = keepingServer("0.18.233");
  await saveDraft(older, (zone) => ({ ...zone, exclusive: { ...zone.exclusive, drivers: 7 } }));
  assert.equal(older.writes.length, 1);
});

test("a saved preset with it is not sent to an older server; one without it is", async () => {
  const withPreset = (book: DispatchBook, zone: ZoneDispatch) => ({ ...book, presets: [...book.presets, { ...presetFrom(zone, "Night", "P-1"), country: "SE" as const }] });
  for (const [version, zone, refused] of [["0.18.240", zoneWith({ as: "radar" }), true], ["0.18.240", zoneDefault("Z002"), false], ["0.18.241", zoneWith({ as: "radar" }), false]] as const) {
    const server = keepingServer(version);
    const { settings, book } = await open(server);
    const run = settings.command("admin.dispatch.preset", { targetId: "Night", value: withPreset(book, zone) })!;
    if (refused) await assert.rejects(run, (error: Error) => error.message === REOFFER_SERVER_OLD);
    else await run.catch((error: Error) => assert.notEqual(error.message, REOFFER_SERVER_OLD));
    assert.equal(server.writes.some((call) => call.path.endsWith("/presets")), !refused, `${version}`);
  }
});

test("Copy to other zones takes it with the part Exclusive only", () => {
  const from = zoneWith({ as: "radar", waitSeconds: 90 });
  assert.deepEqual(copyParts(from, zoneDefault("Z001"), ["exclusive"]).reoffer, from.reoffer);
  assert.deepEqual(copyParts(from, zoneDefault("Z001"), ["radar", "best", "waiting"]).reoffer, REOFFER_DEFAULT);
});

test("a saved preset without it leaves the zone's own; one with it sets it", () => {
  const zone = zoneWith({ as: "radar" });
  const preset = (doc: Doc) => ({ ...presetFrom(zoneDefault("Z001"), "Night", "P-1"), doc });
  assert.deepEqual(applyPreset(zone, preset({}), "SE").reoffer, zone.reoffer);
  assert.deepEqual(applyPreset(zone, preset({ reoffer: { waitSeconds: 60 } }), "SE").reoffer, { ...REOFFER_DEFAULT, waitSeconds: 60 });
});

test("wrong numbers stop the save, in words", () => {
  const more = (patch: Partial<ReofferRules>) => zoneIssues(zoneWith(patch)).filter((issue) => issue.startsWith("Coming back to a driver")).length;
  assert.equal(more({}), 0);
  for (const drivers of [1, 10]) assert.equal(more({ othersFirst: { on: true, drivers } }), 0);
  for (const drivers of [0, 11, 2.5]) assert.equal(more({ othersFirst: { on: true, drivers } }), 1, String(drivers));
  for (const waitSeconds of [0, 1, 600]) assert.equal(more({ waitSeconds }), 0);
  for (const waitSeconds of [-1, 601, 1.5]) assert.equal(more({ waitSeconds }), 1, String(waitSeconds));
});

test("four warnings when the ride can never come back; a warning, never a refusal", () => {
  const base = zoneDefault("Z002");
  const ids = (zone: ZoneDispatch) => reofferWarnings(zone);
  assert.deepEqual(ids(base), []);
  assert.deepEqual(ids({ ...base, reaskLimit: 1 }), ["limitOne"]);
  assert.deepEqual(ids(zoneWith({ as: "exclusive" }, { ...base, exclusive: { ...base.exclusive, on: false } })), ["exclusiveOff"]);
  assert.deepEqual(ids(zoneWith({ as: "exclusive" })), []);
  assert.deepEqual(ids(zoneWith({ as: "radar" }, { ...base, radar: { ...base.radar, on: false } })), ["radarOff"]);
  assert.deepEqual(ids(zoneWith({ as: "either" }, { ...base, radar: { ...base.radar, on: false } })), []);
  assert.deepEqual(ids(zoneWith({ waitSeconds: 300 }, { ...base, searchStopAfterMin: 5 })), ["waitTooLong"]);
  assert.deepEqual(ids(zoneWith({ waitSeconds: 299 }, { ...base, searchStopAfterMin: 5 })), []);
  // Both answers are No: it never comes back because the admin chose so; how and when do not matter then.
  assert.deepEqual(ids(zoneWith({ afterExclusive: false, afterRadar: false, as: "radar", waitSeconds: 300 }, { ...base, searchStopAfterMin: 5, radar: { ...base.radar, on: false } })), []);
  assert.deepEqual(zoneIssues({ ...base, reaskLimit: 1 }), zoneIssues(base));
});

test("See changes: plain words, no field names", () => {
  const lines = changeLines(zoneDefault("Z002"), zoneWith({ afterExclusive: false, afterRadar: false, as: "exclusive", othersFirst: { on: true, drivers: 4 }, waitSeconds: 45 }));
  assert.deepEqual(lines, [
    "After an Exclusive he declined or ignored: Yes → No",
    "After a Radar offer he declined or ignored: Yes → No",
    "How it comes back: As before → As Exclusive",
    "Other drivers first: off → on",
    "Other drivers first, drivers: 2 → 4",
    "Wait before it comes back: off → 45 s",
  ]);
});

test("the words are the contract's own, in three languages", () => {
  for (const [language, dictionary] of [["en", en], ["sv", sv], ["fr", fr]] as const) {
    // The contract's French line still calls the row « Demander au plus »; the row's name on the page wins (contract
    // 0.18.245 corrects it, and then this changes nothing).
    const texts = { ...SPEC.texts[language], combine: SPEC.texts[language].combine.replace("« Demander au plus »", `« ${(fr as Record<string, string>)["Ask one driver at most"]} »`) };
    for (const key of Object.keys(SPEC.texts.en) as (keyof typeof SPEC.texts.en)[]) assert.equal((dictionary as Record<string, string>)[SPEC.texts.en[key]], texts[key], `${language}: ${key}`);
  }
});

test("each row has its 'i' text, and the older-server text and the hints are in every language", () => {
  for (const id of ["reofferAfterExclusive", "reofferAfterRadar", "reofferAs", "reofferOthersFirst", "reofferWait"]) assert.ok(SETTING_INFO[`dispatch.offer.${id}`], id);
  assert.match(SETTING_INFO["dispatch.offer.reofferOthersFirst"]!.range, /1 to 10/);
  assert.match(SETTING_INFO["dispatch.offer.reofferWait"]!.range, /1 to 600/);
  for (const dictionary of [sv, fr] as Record<string, string>[]) assert.ok(dictionary[REOFFER_SERVER_OLD] && dictionary[REOFFER_SERVER_OLD] !== REOFFER_SERVER_OLD);
});

// ANSWERS-B 17:53 (from H): the wait's box shows its "s" after the number in Swedish too, as in French and English;
// and the note "Ask one driver at most: … Change it in …." has no space before its full stop (.dx-note is a flex box
// with a gap: the text goes in one span, like the Ride check note).
test("the wait shows 's' in sv like fr and en; the note at ComebackCard has no gap before its full stop", () => {
  // "s" is also the plural ending ("rider{1}"), empty in Swedish on purpose: it stays. The box's unit is not that word.
  assert.equal((sv as Record<string, string>)["s"], "");
  const fields = readFileSync(new URL("./fields.tsx", import.meta.url), "utf8");
  assert.ok(fields.includes('unit={unit === "s" ? "s" : trx(unit)}'), "a seconds box shows s in every language");
  const card = readFileSync(new URL("./ComebackCard.tsx", import.meta.url), "utf8");
  assert.ok(card.includes('<p className="dx-note"><span>{trn("Ask one driver at most: {0}. Change it in {1}.",'), "the note's text is one span");
});
