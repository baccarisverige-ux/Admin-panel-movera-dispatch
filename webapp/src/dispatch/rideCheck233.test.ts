import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appConfigState, driverAppConfig, riderAppConfig } from "../config/appConfigs.ts";
import { rulesOfDispatch, type ConfigHttp } from "../live/configDocs.ts";
import { createLiveSettings } from "../live/liveSettings.ts";
import { RIDE_CHECK_SETTINGS_DEFAULT } from "../safety/rideCheckSettings.ts";
import { SETTING_INFO } from "../ui/settingInfoTexts.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { changeLines, completeRideCheck, defaultZone, emptyDispatchBook, liveRules, normalizeDispatchBook, publish, RIDE_CHECK_LIMITS, rideCheckDefault, rideCheckIssues, zoneDefault, type DispatchBook, type RideCheckRules } from "./rules.ts";
import { contractAtLeast, readServerContract } from "./rideCheckServer.ts";

/**
 * Job 32, Ride Check, admin part (contract v0.18.233): defaults 15 minutes and 5 000 m (1-30, 100-20 000), four row
 * switches that are saved and read back under NEW names (the old ones were stored but read by nobody), a crash row
 * that is not active, and an older server never gets a number it would read as 500.
 */
type Doc = Record<string, unknown>;
const NOW = "2026-12-22T10:00:00Z";
const OLD = ["farOn", "stopOn", "routeOn", "longerOn", "crashOn"];
const SWITCHES = { farCheckOn: true, stopCheckOn: true, routeCheckOn: true, longerCheckOn: false } as const;
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const picked = (check: unknown) => Object.fromEntries(Object.keys(SWITCHES).map((key) => [key, (check as Doc)[key]]));

/** A server that keeps what it gets: PUT is the draft, publish makes it live, GET gives it back. */
function keepingServer(contract: string | null, rideCheck: Doc | undefined) {
  const docs = new Map<string, { version: number; liveVersion: number; document: Doc }>();
  for (const doc of ["dispatch_document", "rider_app_config", "driver_app_config"]) docs.set(doc === "dispatch_document" ? "dispatch" : doc, { version: 3, liveVersion: 2, document: { ...sample(doc), zoneId: "Z002" } });
  const driver = docs.get("driver_app_config")!;
  if (rideCheck) driver.document["rideCheck"] = rideCheck;
  else delete driver.document["rideCheck"];
  const writes: { path: string; body: Doc }[] = [];
  const missing = () => Object.assign(new Error("none"), { status: 404, reason: "config_not_found" });
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      const url = new URL(path, "http://x");
      const [, , , doc, action] = url.pathname.split("/");
      const entry = url.searchParams.get("zoneId") === "Z002" ? docs.get(doc!) : undefined;
      if (action === "history") return { items: entry ? [{ version: entry.liveVersion, publishedAt: NOW, action: "publish", document: entry.document }] : [] } as T;
      if (!entry) throw missing();
      return structuredClone(entry) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      writes.push({ path, body: body as Doc });
      const entry = docs.get(path.split("/")[3]!)!;
      entry.version += 1;
      entry.document = structuredClone((body as { document: Doc }).document);
      return structuredClone(entry) as T;
    },
    post: async <T,>(path: string, body: unknown) => {
      writes.push({ path, body: body as Doc });
      const entry = docs.get(path.split("/")[3]!)!;
      entry.liveVersion += 1;
      return { version: entry.liveVersion } as T;
    },
    serverContract: async () => contract,
  };
  return { http, writes, rideCheck: () => driver.document["rideCheck"] as Doc };
}

/** The same keeping server with two scopes: the Standard and the zone Z002, each with its own driver document. */
function copyServer(contract: string | null, standard: Doc, zone: Doc) {
  const documents: Record<string, Doc> = { "standard-SE": { ...sample("driver_app_config"), rideCheck: standard }, Z002: { ...sample("driver_app_config"), zoneId: "Z002", rideCheck: zone } };
  const writes: { path: string; body: Doc }[] = [];
  const write = async <T,>(path: string, body: unknown) => { writes.push({ path, body: body as Doc }); return { version: 5, liveVersion: 4, document: (body as Doc)["document"] } as T; };
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      const url = new URL(path, "http://x");
      const id = url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`;
      const [, , , doc, action] = url.pathname.split("/");
      const document = doc === "driver_app_config" ? documents[id] : documents[id] ? { ...sample("rider_app_config"), zoneId: id } : undefined;
      if (action === "history") return { items: document ? [{ version: 2, publishedAt: NOW, action: "publish", document }] : [] } as T;
      if (!document) throw Object.assign(new Error("none"), { status: 404, reason: "zone_not_found" });
      return structuredClone({ version: 3, liveVersion: 2, usesStandard: false, document }) as T;
    },
    put: write,
    post: write,
    serverContract: async () => contract,
  };
  return { http, writes };
}

async function change(server: ReturnType<typeof keepingServer>, patch: Partial<RideCheckRules>) {
  const settings = createLiveSettings(server.http, () => NOW);
  const book = (await settings.readSlice("dispatchRules", emptyDispatchBook())) as DispatchBook;
  const zone = liveRules(book, "Z002");
  const next = publish(book, { Z002: { ...zone, rideCheck: { ...zone.rideCheck, ...patch } } }, {}, ["Z002"], "nora", NOW, "", { direct: true });
  return settings.command("admin.dispatch.publish", { targetId: "dispatch", value: next.book });
}
/** What another admin (or this one after a reload) sees: a new page, a new read. */
async function reload(server: ReturnType<typeof keepingServer>): Promise<RideCheckRules> {
  const book = (await createLiveSettings(server.http, () => NOW).readSlice("dispatchRules", emptyDispatchBook())) as DispatchBook;
  return liveRules(book, "Z002").rideCheck;
}

test("defaults 15 minutes and 5 000 m, ranges 1-30 and 100-20 000", () => {
  const check = rideCheckDefault();
  assert.deepEqual([check.stopMinutes, check.endFarMeters], [15, 5000]);
  assert.deepEqual(RIDE_CHECK_LIMITS.stopMinutes, { min: 1, max: 30 });
  assert.deepEqual(RIDE_CHECK_LIMITS.endFarMeters, { min: 100, max: 20000 });
  assert.equal(RIDE_CHECK_SETTINGS_DEFAULT.longStopMinutes, 15);
  assert.deepEqual(picked(check), SWITCHES);
  assert.deepEqual(rideCheckIssues({ ...check, endFarMeters: 20000, stopMinutes: 30 }), []);
  assert.equal(rideCheckIssues({ ...check, endFarMeters: 20001 }).length, 1);
  assert.equal(rideCheckIssues({ ...check, endFarMeters: 99 }).length, 1);
  assert.equal(rideCheckIssues({ ...check, stopMinutes: 31 }).length, 1);
});

test("both app documents carry the four new switches; no old name and no crash switch", () => {
  const base = appConfigState({ now: NOW } as Parameters<typeof appConfigState>[0]);
  for (const config of [driverAppConfig("Z001", base), riderAppConfig("Z001", base)]) {
    const check = config.rideCheck as unknown as Doc;
    assert.deepEqual(picked(check), SWITCHES);
    for (const name of [...OLD, "crashCheckOn"]) assert.ok(!(name in check), name);
  }
});

test("a zone without the new switches shows the defaults: not an old saved off, not what this browser had", () => {
  const browser = defaultZone({ id: "Z002", kind: "operating" });
  browser.rideCheck = { ...browser.rideCheck, farCheckOn: false, stopCheckOn: false, routeCheckOn: false, longerCheckOn: true, stopMinutes: 3, endFarMeters: 700 };
  const old = { on: true, ...Object.fromEntries(OLD.map((name) => [name, false])) };
  const read = rulesOfDispatch(null, { rideCheck: old }, browser).rideCheck;
  assert.deepEqual(picked(read), SWITCHES);
  assert.deepEqual([read.stopMinutes, read.endFarMeters], [15, 5000], "a missing number is the default too");
  assert.deepEqual(picked(rulesOfDispatch(null, { rideCheck: { farCheckOn: "no", longerCheckOn: 1 } }, browser).rideCheck), SWITCHES, "a broken value is the default");
  // An old book or preset kept in the browser: its old names are not read either.
  assert.deepEqual(picked(completeRideCheck(rideCheckDefault(), old)), SWITCHES);
  const book = normalizeDispatchBook(JSON.parse(JSON.stringify({ ...emptyDispatchBook(), live: { Z002: { ...zoneDefault("Z002"), rideCheck: old } } })));
  assert.deepEqual(picked(liveRules(book, "Z002").rideCheck), SWITCHES);
});

test("the switch does not show ON again after saving: every switch comes back as saved", async () => {
  for (const key of Object.keys(SWITCHES) as (keyof typeof SWITCHES)[]) {
    const server = keepingServer("0.18.233", { on: true, stopMinutes: 2, endFarMeters: 500, farOn: true, stopOn: true, routeOn: true, longerOn: true, crashOn: true });
    assert.equal(await change(server, { [key]: !SWITCHES[key] }), "Published.");
    assert.equal((await reload(server))[key], !SWITCHES[key], `${key} after the first save`);
    assert.deepEqual(picked(await reload(server)), { ...SWITCHES, [key]: !SWITCHES[key] }, "the other switches did not move");
    assert.equal(server.rideCheck()[key], !SWITCHES[key], "the server has it under the new name");
    assert.equal(server.rideCheck()["stopOn"], true, "an old stored name is left as it is");
    assert.deepEqual([server.rideCheck()["stopMinutes"], server.rideCheck()["endFarMeters"]], [2, 500], "a zone's saved numbers stay");
    await change(server, { [key]: SWITCHES[key] });
    assert.equal((await reload(server))[key], SWITCHES[key], `${key} back again`);
  }
});

test("a new server gets up to 20 000 m and gives it back", async () => {
  const server = keepingServer("0.18.233", { on: true, stopMinutes: 2, endFarMeters: 500 });
  await change(server, { endFarMeters: 20000, stopMinutes: 15 });
  const check = await reload(server);
  assert.deepEqual([check.endFarMeters, check.stopMinutes], [20000, 15]);
});

test("an older server (or one that does not say) is not sent more than 5 000 m, nor a switch it would not read", async () => {
  for (const contract of ["0.18.230", "0.18.232", null, "new"]) {
    for (const patch of [{ endFarMeters: 5001 }, { endFarMeters: 20000 }, { stopCheckOn: false }, { longerCheckOn: true }] as Partial<RideCheckRules>[]) {
      const server = keepingServer(contract, { on: true, stopMinutes: 2, endFarMeters: 500 });
      await assert.rejects(change(server, patch), /Ride check/, `${contract} ${JSON.stringify(patch)}`);
      assert.deepEqual(server.writes, [], "refused before anything is written");
    }
    const server = keepingServer(contract, { on: true, stopMinutes: 2, endFarMeters: 500 });
    await change(server, { endFarMeters: 5000, stopMinutes: 15 });
    assert.equal((await reload(server)).endFarMeters, 5000, "up to 5 000 m is saved as before");
  }
});

test("Copy to all zones and Go back to Standard pass the same guard: an older server gets nothing", async () => {
  const plain = { on: true, stopMinutes: 2, endFarMeters: 500 };
  const ways = [
    ["admin.config.copyAppToZones", { targetId: "standard-SE" }],
    ["admin.config.useStandard", { targetId: "Z002", value: { docs: ["rider_app_config", "driver_app_config"] } }],
  ] as const;
  for (const [action, input] of ways) {
    for (const standard of [{ ...plain, endFarMeters: 20000 }, { ...plain, stopCheckOn: false }, { ...plain, longerCheckOn: true }]) {
      for (const contract of ["0.18.232", null]) {
        const old = copyServer(contract, standard, plain);
        await assert.rejects(createLiveSettings(old.http, () => NOW).command(action, input)!, /Ride check/, `${action} ${contract} ${JSON.stringify(standard)}`);
        assert.deepEqual(old.writes, [], "nothing is written");
      }
      const current = copyServer("0.18.233", standard, plain);
      await createLiveSettings(current.http, () => NOW).command(action, input);
      assert.ok(current.writes.length > 0, `${action} on a new server`);
    }
    // Nothing special in it: works on an older server as before.
    for (const same of [plain, { ...plain, endFarMeters: 5000 }, { ...plain, stopCheckOn: true, longerCheckOn: false }]) {
      const old = copyServer("0.18.230", same, { ...plain, stopMinutes: 7 });
      await createLiveSettings(old.http, () => NOW).command(action, input);
      assert.ok(old.writes.length > 0, `${action} ${JSON.stringify(same)}`);
    }
  }
});

test("the server's contract version is read from its health answer; no answer is 'not known'", async () => {
  const asked: string[] = [];
  const answer = (body: unknown, ok = true) => async (url: string) => { asked.push(url); return { ok, json: async () => body } as Response; };
  assert.equal(await readServerContract("https://api.example/", answer({ contract: "0.18.233" }) as typeof fetch), "0.18.233");
  assert.deepEqual(asked, ["https://api.example/healthz"]);
  assert.equal(await readServerContract("https://api.example", answer({ contract: "0.18.233" }, false) as typeof fetch), null);
  assert.equal(await readServerContract("https://api.example", answer({}) as typeof fetch), null);
  assert.equal(await readServerContract("https://api.example", (async () => { throw new Error("down"); }) as typeof fetch), null);
  assert.deepEqual(["0.18.232", "0.18.233", "0.18.1000", "0.19.0", "1.0.0", "", "0.18", null].map((v) => contractAtLeast(v, "0.18.233")), [false, true, true, true, true, false, false, false]);
});

test("change lines name the four switches; the texts exist in three languages and promise no crash check", () => {
  const zone = zoneDefault("Z001");
  const lines = changeLines(zone, { ...zone, rideCheck: { ...zone.rideCheck, farCheckOn: false, stopCheckOn: false, routeCheckOn: false, longerCheckOn: true } });
  assert.deepEqual(lines, ["Ride check when finished far from drop-off: on → off", "Ride check on an unexpected long stop: on → off", "Ride check off the route: on → off", "Ride check when longer than expected: off → on"]);
  const keys = ["Not active yet", "This check is not running yet. Do not count on it.", "The trip takes much longer than the time shown at booking. A traffic jam can start it too.", "Ride check: the server must be updated before you can save more than 5 000 m or change these switches. Nothing was saved."];
  for (const key of keys) for (const [name, dict] of Object.entries({ en, sv, fr })) {
    const text = (dict as Record<string, string>)[key];
    assert.ok(text, `${name}: ${key}`);
    if (name !== "en") assert.notEqual(text, key, `${name}: ${key}`);
  }
  const info = SETTING_INFO;
  assert.match(info["dispatch.rideCheck.unexpectedLongStop"]!.default, /^On, 15\./);
  assert.match(info["dispatch.rideCheck.finishedFarFromDropOff"]!.default, /^On, 5 000\./);
  assert.match(info["dispatch.rideCheck.finishedFarFromDropOff"]!.range, /100 to 20 000/);
  assert.match(info["dispatch.rideCheck.longerThanExpected"]!.default, /^Off\./);
  assert.doesNotMatch(JSON.stringify(info["dispatch.rideCheck.possibleCrash"]), /opens|112/);
});

// B15 (row L-RIDECHECK-OFF-CRASH, ANSWERS-B 17:15): the help of the row "Possible crash" also says that the zone's
// Ride check switch silences the crash question.
test("B15: the Possible crash row says that Ride check off silences the crash question, in en/sv/fr", () => {
  const SAY = "When Ride check is off for the zone, the crash question is off too.";
  assert.equal((en as Record<string, string>)[SAY], SAY);
  assert.equal((sv as Record<string, string>)[SAY], "När Resekontroll är av för zonen är krockfrågan också av.");
  assert.equal((fr as Record<string, string>)[SAY], "Quand la Vérification de sécurité de la course est désactivée pour la zone, la question en cas d'accident l'est aussi.");
  const card = readFileSync(new URL("./RideCheckCard.tsx", import.meta.url), "utf8");
  assert.ok(card.includes('label={tr("Possible crash")} help={`${tr("This check is not running yet. Do not count on it.")} ${tr("When Ride check is off for the zone, the crash question is off too.")}`}'), "at the end of the row's help");
});
