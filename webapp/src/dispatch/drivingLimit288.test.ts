import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { appConfigState, driverAppConfig } from "../config/appConfigs.ts";
import { fakeConfigServer } from "../live/fakeConfigServer.ts";
import type { Doc } from "../live/configDocs.ts";
import { createLiveSettings } from "../live/liveSettings.ts";
import { countryDefault, countryIssues, emptyDispatchBook, liveCountry, publish, type CountryDispatch, type DispatchBook } from "./rules.ts";

/**
 * Contract v0.18.288 (contract.json#drivingLimits.switches; jobs A 4 and A 5): Dispatch › Drivers › Rest after long work,
 * per country, is DriverAppConfig.drivingLimits. The server and the driver app follow it, so the panel must show the
 * server's values, and a change of this rule alone must reach the server.
 */
const NOW = "2026-12-25T13:00:00Z";
const sample = (name: string) => JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/config/${name}.json`, import.meta.url), "utf8")) as Doc;
const DEFAULTS = (contract as unknown as { configDefaults: { drivingLimits: Doc } }).configDefaults.drivingLimits;
const limitsDoc = (id: string, drivingLimits: Doc): Doc => ({ ...sample("driver_app_config"), ...(id.startsWith("standard-") ? {} : { zoneId: id }), drivingLimits });

function server(limits: Record<string, Doc>) {
  const seed: Parameters<typeof fakeConfigServer>[0] = {};
  for (const [id, value] of Object.entries(limits)) seed[`driver_app_config:${id}`] = { liveVersion: 4, document: limitsDoc(id, value) };
  seed["dispatch:standard-SE"] = { liveVersion: 4, document: sample("dispatch_document") };
  seed["rider_app_config:standard-SE"] = { liveVersion: 4, document: sample("rider_app_config") };
  return fakeConfigServer(seed);
}
const open = async (http: ReturnType<typeof server>["http"], had: DispatchBook = emptyDispatchBook()) => {
  const settings = createLiveSettings(http, () => NOW);
  return { settings, book: (await settings.readSlice("dispatchRules", had)) as DispatchBook };
};
const changed = (book: DispatchBook, rest: Partial<CountryDispatch["rest"]>) => {
  const se = liveCountry(book, "SE");
  const next = publish(book, {}, { SE: { ...se, rest: { ...se.rest, ...rest } } }, ["Z001", "Z002"], "nora", NOW, "", { direct: true });
  assert.equal(next.error, undefined);
  return next.book;
};
const limitsOn = (from: ReturnType<typeof server>, id: string) => from.liveDocument(`driver_app_config:${id}`)?.["drivingLimits"];

test("the panel's defaults are the contract's, and what is sent is the contract's fields", () => {
  const { rest } = countryDefault("SE");
  const { maxHoursPerDay, ...others } = DEFAULTS;
  assert.deepEqual({ ...rest }, { workHours: maxHoursPerDay, ...others });
  for (const id of ["Z001", "FR-PC", "TN-TC"]) assert.deepEqual(driverAppConfig(id, appConfigState({ now: NOW })).drivingLimits, DEFAULTS, id);
});

test("the panel shows the server's driving limit, not this browser's own or the defaults", async () => {
  const stored = { maxHoursPerDay: 9, restMinutes: 45, resetAfterOfflineHours: 8, on: false, warnFirstMin: 45, warnLastMin: 15, blockOnline: false };
  const here = server({ "standard-SE": stored });
  const had = { ...emptyDispatchBook(), liveCountries: { SE: { ...countryDefault("SE"), rest: { ...countryDefault("SE").rest, workHours: 11 } } } };
  for (const start of [emptyDispatchBook(), had]) {
    const { rest } = liveCountry((await open(here.http, start)).book, "SE");
    assert.deepEqual(rest, { on: false, workHours: 9, restMinutes: 45, resetAfterOfflineHours: 8, warnFirstMin: 45, warnLastMin: 15, blockOnline: false });
  }
});

test("a stored document without the four settings, or with wrong ones, shows what the server and the app do: the contract's defaults", async () => {
  const had = { ...emptyDispatchBook(), liveCountries: { SE: { ...countryDefault("SE"), rest: { ...countryDefault("SE").rest, on: false, warnFirstMin: 60 } } } };
  for (const stored of [{ maxHoursPerDay: 0, restMinutes: 30, resetAfterOfflineHours: 6 }, { maxHoursPerDay: 0, on: "no", warnFirstMin: 0, warnLastMin: 500, blockOnline: 1 }] as Doc[]) {
    const { rest } = liveCountry((await open(server({ "standard-SE": stored }).http, had)).book, "SE");
    assert.deepEqual(rest, { on: true, workHours: 0, restMinutes: 30, resetAfterOfflineHours: 6, warnFirstMin: 30, warnLastMin: 10, blockOnline: true });
  }
});

test("a change of this rule alone reaches the server: the Standard and each zone with its own driver settings; a reload shows it", async () => {
  const here = server({ "standard-SE": { ...DEFAULTS }, Z002: { ...DEFAULTS, maxHoursPerDay: 10 } });
  const { settings, book } = await open(here.http);
  await settings.command("admin.dispatch.publish", { targetId: "dispatch", value: changed(book, { blockOnline: false, warnFirstMin: 45 }) });
  assert.deepEqual(limitsOn(here, "standard-SE"), { ...DEFAULTS, blockOnline: false, warnFirstMin: 45 });
  assert.deepEqual(limitsOn(here, "Z002"), { ...DEFAULTS, maxHoursPerDay: 10, blockOnline: false, warnFirstMin: 45 }, "only what was changed");
  assert.equal(here.live("driver_app_config:Z001"), 0, "a zone on the Standard gets no copy of its own");
  assert.deepEqual(here.writes().filter((line) => !line.includes("driver_app_config")), [], "nothing else is written");
  const { rest } = liveCountry((await open(here.http)).book, "SE");
  assert.deepEqual([rest.blockOnline, rest.warnFirstMin, rest.warnLastMin], [false, 45, 10]);
});

test("no change of this rule: nothing about it is written", async () => {
  const here = server({ "standard-SE": { ...DEFAULTS, on: false } });
  const { settings, book } = await open(here.http);
  const se = liveCountry(book, "SE");
  const next = publish(book, {}, { SE: { ...se, cancelRateLimitPct: 25 } }, ["Z001"], "nora", NOW, "", { direct: true });
  await settings.command("admin.dispatch.publish", { targetId: "dispatch", value: next.book });
  assert.deepEqual(here.writes(), []);
  assert.equal((limitsOn(here, "standard-SE") as Doc)["on"], false);
});

test("warnings are whole minutes, as the contract says", () => {
  const se = countryDefault("SE");
  assert.equal(countryIssues({ ...se, rest: { ...se.rest, warnFirstMin: 45.5 } }).length, 1);
  const page = readFileSync(new URL("./ZoneSettings.tsx", import.meta.url), "utf8");
  assert.match(page, /warnFirstMin: Math\.round\(warnFirstMin\)/);
  assert.match(page, /warnLastMin: Math\.round\(warnLastMin\)/);
});
