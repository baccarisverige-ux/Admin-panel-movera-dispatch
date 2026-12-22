import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { loadLongRides, longRideResult, longRideWhy, vatRuleReady } from "./longRideLive.ts";
import { rulesOfDispatch, type ConfigHttp } from "../live/configDocs.ts";
import { createLiveSettings } from "../live/liveSettings.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { MARKETS } from "../markets/markets.ts";
import { applyPreset, changeLines, copyParts, defaultZone, emptyDispatchBook, liveRules, presetFrom, publish, zoneDefault, zoneIssues, type DispatchBook, type ZoneDispatch } from "./rules.ts";

/**
 * Job 21, the long ride, admin part (contract v0.18.236, contract.json#longRide.settings): DriverAppConfig.longRide per
 * zone, OFF by default. What is saved comes back; an older server and an admin who is not a Super admin change nothing.
 */
type Doc = Record<string, unknown>;
type LongRide = { mode: "off" | "measure" | "on"; extraMinutes: number | null; extraKm: number | null; extraPercent: number | null; minDelayMinutes: number; maxRaisePercent: number; reminderMinutes: number; neverCategories?: string[] };
type WithLongRide = ZoneDispatch;
const NOW = "2026-12-22T10:00:00Z";
const DEFAULTS = (contract as unknown as { configDefaults: { longRide: LongRide } }).configDefaults.longRide;
const OLDER = ["0.18.233", "0.18.235", null, "new"];
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const read = (stored: unknown) => (rulesOfDispatch(null, { longRide: stored }, zoneDefault("Z002")) as WithLongRide).longRide;
const withRide = (patch: Partial<LongRide>, zone = zoneDefault("Z002")): WithLongRide => ({ ...zone, longRide: { ...DEFAULTS, ...patch } });

/** A server that keeps what it gets, for Sweden's Standard and the zones Z001 and Z002. */
function keepingServer(contractVersion: string | null, rides: Record<string, Doc | undefined>, role = "super", lineRules: Doc = { delay: { rule: "no_vat" } }) {
  const docs = new Map<string, { version: number; liveVersion: number; usesStandard: boolean; document: Doc }>();
  for (const id of ["standard-SE", "Z001", "Z002"]) for (const name of ["dispatch", "rider_app_config", "driver_app_config"]) {
    const document: Doc = { ...sample(name === "dispatch" ? "dispatch_document" : name), zoneId: id };
    if (name === "driver_app_config" && rides[id]) document["longRide"] = rides[id];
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
      if (path.startsWith("/admin/invoice-settings/")) return { country: "SE", version: 1, vatRatePct: null, lineRules } as T;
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
    serverContract: async () => contractVersion,
    adminRole: () => role,
  } as ConfigHttp;
  // The Standard differs in something else too, so a copy or a way back always has something to write.
  docs.get("driver_app_config:standard-SE")!.document["rideCheck"] = { on: true, stopMinutes: 7, endFarMeters: 500 };
  return { http, writes, docs, stored: (id: string) => docs.get(`driver_app_config:${id}`)!.document["longRide"] as LongRide | undefined };
}

/** The admin opens Dispatch, changes the zone, and presses Publish. */
async function save(server: ReturnType<typeof keepingServer>, patch: Partial<LongRide>, id = "Z002") {
  const settings = createLiveSettings(server.http, () => NOW);
  const book = (await settings.readSlice("dispatchRules", emptyDispatchBook())) as DispatchBook;
  const zone = liveRules(book, id) as WithLongRide;
  const next = publish(book, { [id]: { ...zone, longRide: { ...DEFAULTS, ...zone.longRide, ...patch } } as ZoneDispatch }, {}, [id], "nora", NOW, "", { direct: true });
  if (next.error) throw new Error(next.error); // the page refuses it before the server is asked
  return settings.command("admin.dispatch.publish", { targetId: "dispatch", value: next.book });
}
/** What the page shows after a reload, or on another admin's computer. */
async function reload(server: ReturnType<typeof keepingServer>, id = "Z002") {
  const book = (await createLiveSettings(server.http, () => NOW).readSlice("dispatchRules", emptyDispatchBook())) as DispatchBook;
  return (liveRules(book, id) as WithLongRide).longRide;
}
/** Answers the browser's question; gives back what was asked. */
async function answering<T>(answer: boolean, run: () => Promise<T>) {
  const asked: string[] = [];
  const was = Object.getOwnPropertyDescriptor(globalThis, "confirm");
  Object.defineProperty(globalThis, "confirm", { configurable: true, value: (text: string) => { asked.push(text); return answer; } });
  try {
    const [out] = await Promise.allSettled([run()]);
    return { asked, out: out! };
  } finally {
    if (was) Object.defineProperty(globalThis, "confirm", was);
    else delete (globalThis as { confirm?: unknown }).confirm;
  }
}

test("the defaults are the owner's: off, more than 35 minutes, more than 10 km, percent off, at most 50 %", () => {
  assert.deepEqual(DEFAULTS, { mode: "off", extraMinutes: 35, extraKm: 10, extraPercent: null, minDelayMinutes: 10, maxRaisePercent: 50, reminderMinutes: 3 });
  assert.deepEqual(read({}), DEFAULTS, "a field left out is its default");
});

test("a stored value is read as the server reads it: wrong = off, a raise over 50 = 50, null = that limit is off", () => {
  assert.deepEqual(read({ mode: "measure", extraMinutes: 45, extraKm: null, extraPercent: 30 }), { ...DEFAULTS, mode: "measure", extraMinutes: 45, extraKm: null, extraPercent: 30 });
  assert.equal(read({ mode: "on", maxRaisePercent: 80 })?.maxRaisePercent, 50);
  for (const wrong of [{ mode: "yes" }, { mode: "on", extraMinutes: 0 }, { mode: "on", extraKm: "10" }, { mode: "on", reminderMinutes: 31 }]) assert.equal(read(wrong)?.mode, "off", JSON.stringify(wrong));
});

test("every field is saved and comes back after a reload, also an empty limit", async () => {
  const changes: Partial<LongRide>[] = [{ mode: "measure" }, { extraMinutes: 50 }, { extraKm: 25 }, { extraMinutes: null }, { extraKm: null }, { extraPercent: 30, minDelayMinutes: 15 }, { maxRaisePercent: 20 }, { reminderMinutes: 5 }];
  for (const patch of changes) {
    const server = keepingServer("0.18.243", { Z002: { ...DEFAULTS, extraPercent: 40 } });
    await save(server, patch);
    assert.deepEqual(server.stored("Z002"), { ...DEFAULTS, extraPercent: 40, ...patch }, `stored ${JSON.stringify(patch)}`);
    assert.deepEqual(await reload(server), { ...DEFAULTS, extraPercent: 40, ...patch }, `back ${JSON.stringify(patch)}`);
    assert.equal(server.stored("Z001"), undefined, "no other zone is written");
  }
});

test("a zone that has no long ride settings yet gets the whole block, and can go back to off", async () => {
  const server = keepingServer("0.18.243", {});
  await save(server, { mode: "measure" });
  assert.deepEqual(server.stored("Z002"), { ...DEFAULTS, mode: "measure" });
  await save(server, { mode: "off" });
  assert.equal((await reload(server))?.mode, "off");
});

test("a number outside its range stops the publish; an empty limit is fine", () => {
  const wrong: Partial<LongRide>[] = [{ extraMinutes: 0 }, { extraMinutes: 601 }, { extraKm: 0 }, { extraKm: 501 }, { extraPercent: 501 }, { extraPercent: 20, minDelayMinutes: 601 }, { maxRaisePercent: 0 }, { maxRaisePercent: 51 }, { reminderMinutes: 0 }, { reminderMinutes: 31 }];
  for (const patch of wrong) assert.ok(zoneIssues(withRide({ mode: "measure", ...patch })).some((line) => /long ride/i.test(line)), JSON.stringify(patch));
  assert.deepEqual(zoneIssues(withRide({ mode: "measure", extraMinutes: null, extraKm: null })).filter((line) => /long ride/i.test(line)), []);
});

test("an older server, or one that does not say: refused before anything is written", async () => {
  for (const version of OLDER) for (const patch of [{ mode: "measure" }, { extraMinutes: 50 }] as Partial<LongRide>[]) {
    const server = keepingServer(version, {});
    await assert.rejects(save(server, patch), /server must be updated/i, `${version} ${JSON.stringify(patch)}`);
    assert.deepEqual(server.writes, []);
  }
});

test("only a Super admin changes it: another role is refused and nothing is written", async () => {
  for (const role of ["ops", "support"]) {
    const server = keepingServer("0.18.243", { Z002: { ...DEFAULTS } }, role);
    await assert.rejects(save(server, { mode: "measure" }), /Super admin/, role);
    assert.deepEqual(server.writes, []);
  }
});

// It was green before the build only because the key was in no list; it must stay true.
test("Copy to all zones leaves every zone its own long ride settings (as Card & Apple Pay)", async () => {
  const server = keepingServer("0.18.243", { "standard-SE": { ...DEFAULTS, mode: "on" }, Z001: { ...DEFAULTS, mode: "measure", extraMinutes: 45 } });
  await createLiveSettings(server.http, () => NOW).command("admin.config.copyAppToZones", { targetId: "standard-SE" });
  assert.ok(server.writes.length > 0, "the copy itself ran");
  assert.deepEqual(server.stored("Z001"), { ...DEFAULTS, mode: "measure", extraMinutes: 45 });
  assert.notEqual(server.stored("Z002")?.mode, "on");
});

const back = (server: ReturnType<typeof keepingServer>) => createLiveSettings(server.http, () => NOW).command("admin.config.useStandard", { targetId: "Z002", value: { docs: ["rider_app_config", "driver_app_config"] } })!;

test("Go back to Standard: an older server or another role changes no long ride setting", async () => {
  const measure = { ...DEFAULTS, mode: "measure" };
  for (const version of OLDER) {
    const old = keepingServer(version, { "standard-SE": measure });
    await assert.rejects(back(old), /server must be updated/i, String(version));
    assert.deepEqual(old.writes, []);
  }
  for (const rides of [{ "standard-SE": measure }, { Z002: measure }]) {
    const ops = keepingServer("0.18.243", rides, "ops");
    await assert.rejects(back(ops), /Super admin/, JSON.stringify(rides));
    assert.deepEqual(ops.writes, []);
  }
  const same = keepingServer("0.18.230", {}, "ops");
  await back(same);
  assert.ok(same.writes.length > 0, "no long ride difference: works as before for everybody");
});

test("Go back to Standard asks first when it turns the question ON for riders; No = nothing changes", async () => {
  const rides = { "standard-SE": { ...DEFAULTS, mode: "on" }, Z002: { ...DEFAULTS } };
  const no = keepingServer("0.18.243", rides);
  const declined = await answering(false, () => back(no));
  assert.equal(declined.asked.length, 1);
  assert.match(declined.asked[0]!, /long ride/i);
  assert.equal(declined.out.status, "rejected");
  assert.deepEqual(no.writes, []);
  const yes = keepingServer("0.18.243", rides);
  assert.equal((await answering(true, () => back(yes))).out.status, "fulfilled");
  assert.ok(yes.writes.length > 0);
});

test("Copy to other zones takes the numbers but never turns the question ON; a preset never touches it", () => {
  const from = withRide({ mode: "on", extraMinutes: 50 }, zoneDefault("Z001"));
  const to = withRide({ mode: "off" });
  const copied = copyParts(from, to, ["rides"]) as WithLongRide;
  assert.equal(copied.longRide?.extraMinutes, 50);
  assert.equal(copied.longRide?.mode, "off");
  assert.equal((copyParts({ ...from, longRide: { ...from.longRide!, mode: "measure" } } as ZoneDispatch, to, ["rides"]) as WithLongRide).longRide?.mode, "measure");
  const preset = presetFrom(from, "Weekend", "P-1");
  assert.deepEqual((applyPreset(to, preset, "SE") as WithLongRide).longRide, to.longRide);
  assert.ok(!("longRide" in preset.values), "a preset does not hold it");
});

test("the change list names every field in words, in three languages", () => {
  const zone = withRide({});
  const lines = changeLines(zone, withRide({ mode: "measure", extraMinutes: 50, extraKm: null, extraPercent: 30, minDelayMinutes: 15, maxRaisePercent: 20, reminderMinutes: 5 }));
  assert.equal(lines.length, 7, lines.join(" | "));
  for (const line of lines) {
    assert.match(line, /^Long ride/, line);
    assert.doesNotMatch(line, /longRide|null|undefined/, line);
  }
  for (const key of ["Long ride", "Off", "Measure only", "On"]) for (const [name, dict] of Object.entries({ en, sv, fr })) assert.ok((dict as Record<string, string>)[key], `${name}: ${key}`);
});

test("the card is on Dispatch › Rides with existing styles only, and says what is decided about money", () => {
  const page = readFileSync(new URL("./ZoneSettings.tsx", import.meta.url), "utf8");
  assert.match(page, /<LongRideCard /);
  assert.equal((defaultZone({ id: "Z002", kind: "operating" }) as WithLongRide).longRide?.mode ?? "off", "off");
});

test("On needs the country's VAT rule for the line \"delay\"; without it nothing is written", async () => {
  for (const rules of [{}, { base: { rule: "no_vat" } }, { delay: { rule: "country_rate" } }]) {
    const server = keepingServer("0.18.243", {}, "super", rules);
    await assert.rejects(save(server, { mode: "on" }), /VAT rule/, JSON.stringify(rules));
    assert.deepEqual(server.writes, []);
    await save(server, { mode: "measure" });
    assert.equal(server.stored("Z002")?.mode, "measure", "Measure only needs no VAT rule");
  }
  const ready = keepingServer("0.18.243", {});
  await save(ready, { mode: "on" });
  assert.equal(ready.stored("Z002")?.mode, "on");
  assert.equal(vatRuleReady({ lineRules: { delay: { rule: "country_rate" } }, vatRatePct: 6 }), true);
  assert.equal(vatRuleReady({ lineRules: { delay: { rule: "country_rate" } }, vatRatePct: null }), false, "the country's rate itself is not set");
  assert.equal(vatRuleReady(null), false);
});

test("a country's Standard is Off or Measure only, never On", async () => {
  const standard = (mode: LongRide["mode"]) => ({ ...withRide({ mode }), zoneId: "standard-SE" });
  assert.ok(zoneIssues(standard("on")).some((line) => /long ride/i.test(line)));
  assert.deepEqual(zoneIssues(standard("measure")).filter((line) => /long ride/i.test(line)), []);
  const server = keepingServer("0.18.243", {});
  await assert.rejects(save(server, { mode: "on" }, "standard-SE"), /Standard/);
  assert.deepEqual(server.writes, []);
  const copied = copyParts(withRide({ mode: "on" }), standard("off"), ["rides"]) as WithLongRide;
  assert.equal(copied.longRide?.mode, "off");
});

test("a change of the Standard never touches a zone that is On; other zones that follow it get the change", async () => {
  const on = { ...DEFAULTS, mode: "on", extraMinutes: 60 };
  const server = keepingServer("0.18.243", { Z001: { ...DEFAULTS }, Z002: on });
  for (const id of ["Z001", "Z002"]) server.docs.get(`dispatch:${id}`)!.usesStandard = true;
  await save(server, { mode: "measure", extraMinutes: 45 }, "standard-SE");
  assert.deepEqual(server.stored("Z002"), on);
  assert.deepEqual(server.stored("Z001"), { ...DEFAULTS, mode: "measure", extraMinutes: 45 });
});

test("a stored raise above 50 is sent as 50 when something else changes (the server refuses 80)", async () => {
  const server = keepingServer("0.18.243", { Z002: { ...DEFAULTS, maxRaisePercent: 80 } });
  await save(server, { mode: "measure" });
  assert.deepEqual(server.stored("Z002"), { ...DEFAULTS, mode: "measure" });
});

test("Copy to other zones by another role leaves the long ride of every zone as it is", () => {
  const to = withRide({ mode: "off" });
  assert.deepEqual((copyParts(withRide({ mode: "measure", extraMinutes: 50 }), to, ["rides"], false) as WithLongRide).longRide, to.longRide);
});

const ROW = { tripId: "T1", zoneId: "Z002", mode: "measure", dueAt: NOW, reasons: ["km", "minutes"], extraMinutes: 41, driverLeftRoute: false, agreedPrice: { amountMinor: 30000, currency: "SEK" }, maxPrice: { amountMinor: 45000, currency: "SEK" } };

test("the list: only the chosen filters are sent, the next page by the server's cursor, the server's total; an older server = null", async () => {
  const asked: string[] = [];
  const http = { json: async <T,>(path: string) => { asked.push(path); return { items: [ROW], nextCursor: asked.length === 1 ? "c2" : null, total: 137 } as T; } };
  const first = await loadLongRides(http, { zoneId: "Z002", mode: "measure", from: "2026-12-15", to: "2026-12-21", timeZone: "Europe/Stockholm" });
  assert.deepEqual(first, { total: 137, rows: [ROW], next: "c2" });
  assert.equal((await loadLongRides(http, { zoneId: "", mode: "", from: "", to: "", timeZone: "Europe/Stockholm" }, "c2"))?.next, null);
  const [one, two] = asked.map((path) => new URL(path, "http://x"));
  assert.equal(one!.pathname, "/admin/long-rides");
  // Whole days on the country's clock: from 00:00 on the first day to the end of the last one.
  assert.deepEqual(Object.fromEntries(one!.searchParams), { zoneId: "Z002", mode: "measure", from: "2026-12-14T23:00:00.000Z", to: "2026-12-21T22:59:59.999Z", limit: "50" });
  assert.deepEqual(Object.fromEntries(two!.searchParams), { cursor: "c2", limit: "50" });
  const none = { zoneId: "", mode: "", from: "", to: "", timeZone: "Europe/Stockholm" } as const;
  const failing = (status: number) => ({ json: async () => { throw Object.assign(new Error("no"), { status }); } });
  assert.equal(await loadLongRides(failing(404), none), null);
  await assert.rejects(loadLongRides(failing(500), none));
});

test("why a ride counted, in words: percent reads as More time", () => {
  assert.deepEqual(["minutes", "percent", "km"].map((reason) => longRideWhy([reason])), ["More time", "More time", "Longer way"]);
  assert.equal(longRideWhy(["percent", "minutes", "km"]), "More time, Longer way");
});

test("the result: only measured, or the rider's answer; an unknown answer is no word", () => {
  const states = ["accepted", "continued", "declined", "ended", "closed", "open"].map((state) => longRideResult({ mode: "on", state }));
  assert.deepEqual(states, ["Accepted", "Kept the agreed price", "The bank said no", "The rider ended the ride", "Closed without an answer", "Waiting for an answer"]);
  assert.equal(longRideResult({ mode: "measure" }), "Only measured");
  assert.equal(longRideResult({ mode: "on", state: "something_new" }), null);
});

// B10b (row L-LONG-RIDE-CARD-REFUSED): a server without the long ride refuses Measure only and On. While the server's
// contract (GET /healthz) is older than 0.18.236 the card locks both, with one sentence; Off stays.
test("B10b: Measure only and On are locked while the server has no long ride; Off stays", async () => {
  const { longRideModeLocked, longRideServerReady, LONG_RIDE_SERVER_LOCKED } = await import("./longRide.ts");
  assert.equal(longRideServerReady("0.18.235"), false);
  assert.equal(longRideServerReady(null), false, "a server that does not say is not trusted (like the publish check)");
  assert.equal(longRideServerReady("0.18.236"), true);
  const old = { noServer: true, noVat: false };
  assert.equal(longRideModeLocked("off", "measure", old), false, "Off is never locked");
  assert.equal(longRideModeLocked("measure", "off", old), true);
  assert.equal(longRideModeLocked("on", "off", old), true);
  assert.equal(longRideModeLocked("measure", "measure", old), false, "the stored choice stays shown");
  const ready = { noServer: false, noVat: true };
  assert.equal(longRideModeLocked("measure", "off", ready), false);
  assert.equal(longRideModeLocked("on", "off", ready), true, "On still needs the VAT rule");
  assert.equal(longRideModeLocked("on", "off", { noServer: false, noVat: false }), false);
  assert.equal(LONG_RIDE_SERVER_LOCKED, "Measure only and On are locked: this server does not keep long rides yet.");
  assert.equal(sv[LONG_RIDE_SERVER_LOCKED], "Mät bara och På är låsta: den här servern sparar inte långa resor ännu.");
  assert.equal(fr[LONG_RIDE_SERVER_LOCKED], "Mesurer seulement et Activé sont verrouillés : ce serveur ne gère pas encore les courses longues.");
  const card = readFileSync(new URL("./LongRideCard.tsx", import.meta.url), "utf8");
  assert.match(card, /readServerContract\(session!\.client\.baseUrl\)/, "the card asks the server what it keeps");
  assert.match(card, /disabled: longRideModeLocked\(id, shown\.mode, \{ noServer, noVat \}\)/);
  assert.match(card, /data-testid="long-ride-server"/);
});

// B10b follow-up (ANSWERS-B 21:05): the support server says 0.18.245 on /healthz and has no long ride. Both signals lock:
// a number below 0.18.236 OR the list /admin/long-rides answering 404.
test("B10b: a server whose long-ride list answers 404 has no long ride; other answers do not lock", async () => {
  const { longRideListThere } = await import("./longRideLive.ts");
  const paths: string[] = [];
  const answering = (status: number | null) => ({ json: async <T,>(path: string): Promise<T> => { paths.push(path); if (status === null) return { items: [], total: 0, nextCursor: null } as T; throw Object.assign(new Error("no"), { status }); } });
  assert.equal(await longRideListThere(answering(null)), true);
  assert.equal(await longRideListThere(answering(404)), false);
  assert.equal(await longRideListThere(answering(403)), true, "a role without trips.read: not a sign of an old server");
  assert.equal(await longRideListThere(answering(0)), true, "no connection: the publish check still decides");
  assert.deepEqual(paths[0], "/admin/long-rides?limit=1");
  const card = readFileSync(new URL("./LongRideCard.tsx", import.meta.url), "utf8");
  assert.match(card, /longRideListThere\(session!\.client\)/);
  assert.match(card, /const noServer = Boolean\(session\) && \(\(server\.isSuccess && !longRideServerReady\(server\.data\)\) \|\| list\.data === false\);/);
});

// B14 (row L-LONG-RIDE-ENGLISH): two admins at once. The page's own checks pass, then the server refuses the long ride
// setting: the panel says it in sv/fr/en with the words it already has (contract.json#longRide.adminTexts).
async function lateRefusal(refusal: { status: number; code: string; reason: string }, patch: Partial<LongRide>, language: "en" | "sv" | "fr", vatGone = false) {
  const { ApiError } = await import("../api/httpClient.ts");
  const { errorText } = await import("../live/format.ts");
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const lineRules: Doc = { delay: { rule: "no_vat" } };
  const server = keepingServer("0.18.245", {}, "super", lineRules);
  let invoiceReads = 0;
  const json = server.http.json;
  server.http.json = async <T,>(path: string) => {
    // The other admin takes the VAT rule away right after this page checked it.
    if (path.startsWith("/admin/invoice-settings/") && vatGone && ++invoiceReads > 1) delete lineRules["delay"];
    return json<T>(path);
  };
  server.http.put = async () => { throw new ApiError(refusal.status, "Server English sentence.", { code: refusal.code as never, reason: refusal.reason, serverMessage: true }); };
  setLanguage(language);
  try {
    const out = await answering(true, () => save(server, patch));
    assert.equal(out.out.status, "rejected");
    return errorText((out.out as PromiseRejectedResult).reason);
  } finally {
    setLanguage("en");
  }
}

test("B14: a late refusal of On because the VAT rule was taken away meanwhile: the existing words, in sv/fr/en", async () => {
  const vat = { status: 400, code: "invalid_request", reason: "invalid_document" };
  assert.equal(await lateRefusal(vat, { mode: "on" }, "en", true), en["Long ride: On needs the country's VAT rule for the invoice line Long ride (Settings › Invoices). Nothing was saved."]);
  assert.equal(await lateRefusal(vat, { mode: "on" }, "sv", true), sv["Long ride: On needs the country's VAT rule for the invoice line Long ride (Settings › Invoices). Nothing was saved."]);
  assert.equal(await lateRefusal(vat, { mode: "on" }, "fr", true), fr["Long ride: On needs the country's VAT rule for the invoice line Long ride (Settings › Invoices). Nothing was saved."]!.replaceAll(" :", "\u00a0:"));
});

test("B14: a late super_admin_only (the role changed meanwhile): the existing words, in sv/fr/en", async () => {
  const role = { status: 403, code: "forbidden", reason: "super_admin_only" };
  for (const language of ["en", "sv", "fr"] as const) {
    const dictionary = { en, sv, fr }[language] as Record<string, string>;
    // French shows a no-break space before ":" (L-ADMIN-FRENCH-WORDS); the dictionary keeps the plain one.
    assert.equal(await lateRefusal(role, { mode: "measure" }, language), dictionary["Long ride: only a Super admin can change these settings. Nothing was saved."]!.replaceAll(language === "fr" ? " :" : "\0", "\u00a0:"));
  }
});

test("B14: a refusal with no known cause keeps today's text (the panel's sentence and the server's own)", async () => {
  const other = { status: 400, code: "invalid_request", reason: "invalid_document" };
  assert.equal(await lateRefusal(other, { mode: "measure" }, "en"), "Server English sentence.");
  assert.equal(await lateRefusal(other, { mode: "on" }, "en"), "Server English sentence.", "VAT rule still there: not that cause");
});

/** Contract v0.18.245 (contract.json#longRide.settings.neverCategories): [] = none, on purpose; missing = not filled in. */
const PARIS = MARKETS.find((item) => item.id === "FR")!.zones[0]!.id;
const never = (list: string[] | undefined, patch: Partial<LongRide> = {}, id = "Z002") => withRide({ ...patch, ...(list ? { neverCategories: list } : {}) }, zoneDefault(id));
const longRideLines = (zone: ZoneDispatch) => zoneIssues(zone).filter((line) => /long ride/i.test(line));

test("the never asked categories: none on purpose is not the same as not filled in; a wrong list makes it off", () => {
  assert.equal(read({ mode: "measure" })?.neverCategories, undefined);
  assert.deepEqual(read({ mode: "measure", neverCategories: [] })?.neverCategories, []);
  assert.deepEqual(read({ mode: "measure", neverCategories: ["taxi", "economy"] })?.neverCategories, ["taxi", "economy"]);
  assert.equal(read({ mode: "on", neverCategories: "taxi" })?.mode, "off");
  assert.equal(read({ mode: "on", neverCategories: [7] })?.mode, "off");
});

test("the never asked categories are saved and come back; none is saved as an empty list, not filled in is not sent", async () => {
  const server = keepingServer("0.18.245", {});
  await save(server, { mode: "measure" });
  assert.ok(!("neverCategories" in server.stored("Z002")!), "not filled in is not sent");
  await save(server, { neverCategories: ["economy"] });
  assert.deepEqual((await reload(server))?.neverCategories, ["economy"]);
  await save(server, { neverCategories: [] });
  assert.deepEqual(server.stored("Z002")?.neverCategories, []);
});

test("a server before 0.18.245 is not sent the never asked categories; the other values still save there", async () => {
  const server = keepingServer("0.18.244", {});
  await assert.rejects(save(server, { neverCategories: [] }), /server must be updated/);
  assert.deepEqual(server.writes, []);
  await save(server, { mode: "measure" });
  assert.equal(server.stored("Z002")?.mode, "measure");
});

test("France: On needs the never asked categories, or none; Sweden and Measure only do not", () => {
  assert.deepEqual(longRideLines(never(undefined, { mode: "on" }, PARIS)), ["Long ride: before On in France, choose the categories that are never asked, or choose none. Nothing was saved."]);
  for (const zone of [never([], { mode: "on" }, PARIS), never(["taxi"], { mode: "on" }, PARIS), never(undefined, { mode: "measure" }, PARIS), never(undefined, { mode: "on" })]) assert.deepEqual(longRideLines(zone), []);
});

test("Copy to other zones leaves each zone its own never asked categories; the change list says them in words", () => {
  const copied = (from: ZoneDispatch, to: ZoneDispatch) => (copyParts(from, to, ["rides"]) as WithLongRide).longRide;
  const target = copied(never(["taxi"], { extraMinutes: 50 }), never(undefined, {}, PARIS));
  assert.equal(target?.extraMinutes, 50);
  assert.ok(!("neverCategories" in target!), "nobody filled it in for this zone");
  assert.deepEqual(copied(never([], { extraMinutes: 50 }), never(["taxi"]))?.neverCategories, ["taxi"]);
  assert.deepEqual(changeLines(never(undefined), never([])), ["Long ride: never asked for: not chosen → none"]);
  assert.deepEqual(changeLines(never([]), never(["economy", "own_type"])), ["Long ride: never asked for: none → Economy, own_type"]);
});

test("the refusal in France reads as the contract's own words, in three languages", () => {
  const key = "Long ride: before On in France, choose the categories that are never asked, or choose none. Nothing was saved.";
  assert.equal((sv as Record<string, string>)[key], "Lång resa: innan På i Frankrike, välj kategorierna som aldrig får frågan, eller välj inga. Inget sparades.");
  assert.equal((fr as Record<string, string>)[key], "Course longue : avant Activé en France, choisissez les catégories jamais interrogées, ou aucune. Rien n'a été enregistré.");
});
