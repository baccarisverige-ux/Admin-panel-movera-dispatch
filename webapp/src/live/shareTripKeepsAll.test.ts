import { test } from "node:test";
import assert from "node:assert/strict";
import { setLiveMarketZones } from "../markets/markets.ts";
import { DISPATCH_KEY, liveRules, publish, zoneDefault, type DispatchBook } from "../dispatch/rules.ts";
import { appConfigState, driverAppConfig, riderAppConfig } from "../config/appConfigs.ts";
import { dispatchDocumentOf, type ConfigHttp, type Doc } from "./configDocs.ts";
import { createLiveSettings } from "./liveSettings.ts";

/**
 * Share trip page (contract 0.18.325, contract.json#shareTrip.ridePage.setting): beside `on` the zone's rider document
 * also carries shareTrip.lastViewMinutes and shareTrip.stopAddress. The page does not show them: a Dispatch save leaves
 * them as the server has them.
 */
const ZONE = "Z900";
const NOW = "2026-11-16T09:00:00Z";
type Row = { version: number; liveVersion: number; usesStandard: boolean; document: Doc };

function server(rows: Record<string, Row>) {
  const state = { riderReadFails: false, puts: [] as string[] };
  const keyOf = (path: string) => {
    const url = new URL(`http://x${path}`);
    return `${url.pathname.split("/")[3]}:${url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`}`;
  };
  const notFound = () => Object.assign(new Error("not found"), { status: 404, reason: "zone_not_found" });
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      if (!path.startsWith("/admin/config/") || path.includes("/history")) throw notFound();
      const key = keyOf(path);
      if (state.riderReadFails && key === `rider_app_config:${ZONE}`) throw Object.assign(new Error("unavailable"), { status: 503 });
      const row = rows[key];
      if (!row) throw notFound();
      return structuredClone(row) as T;
    },
    put: async <T,>(path: string, body: unknown) => {
      const { document, expectedVersion } = body as { document: Doc; expectedVersion: number };
      const key = `${path.split("/")[3]}:${(body as { zoneId?: string }).zoneId}`;
      const row = rows[key]!;
      if (row.version !== expectedVersion) throw Object.assign(new Error("changed"), { status: 409 });
      state.puts.push(key);
      rows[key] = { ...row, version: row.version + 1, usesStandard: false, document: structuredClone(document) };
      return { version: rows[key].version } as T;
    },
    post: async <T,>(path: string, body: unknown) => {
      const key = `${path.split("/")[3]}:${(body as { zoneId?: string }).zoneId}`;
      const row = rows[key]!;
      rows[key] = { ...row, version: row.version + 1, liveVersion: row.liveVersion + 1 };
      return { version: rows[key].version } as T;
    },
  };
  return { http, rows, state };
}

/** The zone on the server, its rider document with all three Share trip values. */
function zone3(on: boolean, usesStandard = false) {
  setLiveMarketZones([{ id: ZONE, name: "Testzone", city: "Testzone", kind: "operating", center: [0, 0], country: "SE" }]);
  const zone = zoneDefault(ZONE);
  const state = appConfigState({ now: NOW, dispatch: { live: { [ZONE]: { ...zone, shareTrip: { on } } } } as never });
  const rider = { ...(riderAppConfig(ZONE, state) as unknown as Doc), shareTrip: { on, lastViewMinutes: 30, stopAddress: true } };
  const row = (document: Doc): Row => ({ version: 3, liveVersion: 3, usesStandard: false, document });
  return server({
    [`dispatch:${ZONE}`]: row(dispatchDocumentOf(zone, ZONE, null)),
    [`driver_app_config:${ZONE}`]: row(driverAppConfig(ZONE, state) as unknown as Doc),
    [`rider_app_config:${ZONE}`]: { ...row(rider), usesStandard },
  });
}

const shareOf = (rows: Record<string, Row>) => rows[`rider_app_config:${ZONE}`]!.document["shareTrip"];

function edited(book: DispatchBook, patch: (zone: ReturnType<typeof liveRules>) => ReturnType<typeof liveRules>): DispatchBook {
  const done = publish(book, { [ZONE]: patch(liveRules(book, ZONE)) }, {}, [ZONE], "nora", NOW, "");
  assert.ok(!done.error, done.error ?? "");
  return done.book;
}

const save = async (http: ConfigHttp, patch: (zone: ReturnType<typeof liveRules>) => ReturnType<typeof liveRules>) => {
  const settings = createLiveSettings(http, () => NOW);
  const book = (await settings.readSlice(DISPATCH_KEY, null)) as DispatchBook;
  assert.equal(await settings.command("admin.dispatch.publish", { targetId: "dispatch", value: edited(book, patch) }), "Published.");
};

for (const usesStandard of [false, true]) {
  const which = usesStandard ? "a zone on its country's standard" : "a zone with its own rider document";
  test(`${which}: a save of another setting keeps all Share trip values`, async () => {
    const { http, rows } = zone3(true, usesStandard);
    try {
      await save(http, (zone) => ({ ...zone, longTripKm: zone.longTripKm + 5 }));
      assert.deepEqual(shareOf(rows), { on: true, lastViewMinutes: 30, stopAddress: true });
    } finally { setLiveMarketZones(null); }
  });
  for (const on of [true, false]) test(`${which}: Share trip turned ${on ? "off" : "on"} keeps the two other values`, async () => {
    const { http, rows } = zone3(on, usesStandard);
    try {
      await save(http, (zone) => ({ ...zone, shareTrip: { on: !on } }));
      assert.deepEqual(shareOf(rows), { on: !on, lastViewMinutes: 30, stopAddress: true });
    } finally { setLiveMarketZones(null); }
  });
}
