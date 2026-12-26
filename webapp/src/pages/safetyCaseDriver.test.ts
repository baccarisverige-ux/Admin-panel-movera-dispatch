import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { applyEvent, incidentRecord, type IncidentFeedEvent, type ServerIncident } from "../live/incidents.ts";
import { marketZoneIds } from "../markets/markets.ts";

/**
 * Incidents (live): the case card shows the driver's name, car and plate from the case's own answer (Incident.driver),
 * so a Safety admin, who does not read the drivers list, knows whom to look for. A server that does not send them: the
 * loaded lists, as before. SafetyPage is bundled with esbuild and drawn with react-dom/server; `lists` are the records.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const ZONE_A = marketZoneIds("SE")[0]!;
type Row = Record<string, unknown>;
/** `limits`: GET /admin/incidents/settings?country= per country, already read. */
type Draw = (path: string, lists: Record<string, Row[]>, slices?: Record<string, unknown>, limits?: Record<string, unknown>) => string;

async function bundle(): Promise<{ draw: Draw; done: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), "safety-driver-"));
  const out = join(dir, "safety.mjs");
  const { build } = await import("esbuild");
  await build({
    stdin: {
      contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router"; import { QueryClient, QueryClientProvider } from "@tanstack/react-query"; import { setLiveData } from "../live/realData.ts"; import { SafetyPage } from "./SafetyPage.tsx";
export const draw = (path, lists, slices = {}, limits = {}) => {
  globalThis.__safety = { lists, slices }; setLiveData(true);
  const cache = new QueryClient();
  for (const [country, settings] of Object.entries(limits)) cache.setQueryData(["slice", "incidentOps", "case", country], { rev: 1, settings });
  for (const [key, rows] of Object.entries(lists)) { const [name, zone] = key.split("|"); if (zone) cache.setQueryData(["records", name, JSON.stringify(zone), "A1"], rows); }
  try { return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(QueryClientProvider, { client: cache }, createElement(SafetyPage)))); }
  finally { setLiveData(false); }
};`,
      resolveDir: here, loader: "tsx",
    },
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    plugins: [{
      name: "safety-stubs",
      setup(b) {
        const none = (name: string) => `export const ${name} = () => null;`;
        const stubs: Record<string, string> = {
          hooks: `export { emptySafety, safetyAction } from "../safety/ops.ts";
export const useRecords = (name, scope, options = {}) => { if (scope) throw new Error("the top-bar hook was asked for zone " + scope); return ({ data: options.enabled === false ? undefined : globalThis.__safety.lists[name] ?? [], isLoading: false, isFetching: false, error: (globalThis.__safety.lists.failed ?? []).includes(name) ? new Error("no") : null, dataUpdatedAt: 0 }); };
export const useSlice = (key, fallback) => ({ value: globalThis.__safety.slices[key] ?? fallback, loading: false });
export const useCommands = () => ({ busy: false, run: async () => ({}) });`,
          useMarketScope: `import { market } from "../markets/markets.ts"; export const useMarketScope = () => ({ country: "SE", zones: ["${ZONE_A}"], effective: "${ZONE_A}", denied: false, market: market("SE") });`,
          SessionContext: `export const useSession = () => ({ agent: { id: "A1", role: "super", scope: { zones: "all" } } });`,
          permissions: "export const can = () => true;",
          AdminApiContext: "export const useAdminApi = () => ({});",
          CommandButton: `import { createElement } from "react"; export const CommandButton = (p) => createElement("button", { "data-command": p.command, "data-target": p.targetId, "data-scope": p.scope, disabled: p.disabled }, p.children);`,
          maps: none("MapPanel"), RouteMap: none("RouteMap"), IncidentSettings: none("IncidentSettingsView"), RideCheckLog: none("RideCheckLog"), ListCount: none("ListCount"),
          LiveEmergencyContacts: none("LiveEmergencyContacts"), LiveReveal: none("LiveRevealContacts"), useOpenTrip: none("useOpenTrip"), useTripRoadRecord: none("useTripRoadRecord"),
          useCountrySettings: "export const useCountrySettings = () => ({ book: {}, loading: false });",
          countrySettings: "export const countrySettingsOf = () => ({ emergencyNumbers: [] });",
          TripParts: "export const agentName = (id) => id;",
        };
        b.onResolve({ filter: new RegExp(`/(${Object.keys(stubs).join("|")})$`) }, (args) => (args.importer.endsWith("SafetyPage.tsx") ? { path: args.path.split("/").at(-1)!, namespace: "stub" } : undefined));
        // The bundler ignores letter case (cardDebts.ts / CardDebts.tsx): take the file with the exact name.
        b.onResolve({ filter: /^\.\.?\// }, (args) => { const path = [".ts", ".tsx"].map((ext) => join(args.resolveDir, args.path + ext)).find((file) => existsSync(file)); return path ? { path } : undefined; });
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: stubs[args.path]!, loader: "js", resolveDir: here }));
      },
    }],
  });
  const { draw } = (await import(pathToFileURL(out).href)) as { draw: Draw };
  return { draw, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const INCIDENT = { incidentId: "inc_1", tripId: "trp_1", kind: "sos", severity: "critical", status: "open", version: 1, raisedBy: "rider", zoneId: ZONE_A, riderId: "rdr_1", driverId: "drv_1", openedAt: "2026-07-01T10:00:00Z" } as const;
const FACTS = { name: "Anna Berg", car: "Volvo V60, Black", plate: "ABC123" };
const incident = (more: Row = {}) => incidentRecord({ ...INCIDENT, ...more } as ServerIncident) as unknown as Row;
const lists = (row: Row, more: Record<string, Row[]> = {}): Record<string, Row[]> => ({ openIncidents: [row], incidents: [row], drivers: [], vehicles: [], riders: [], trips: [], ...more });
const people = (html: string) => /<section class="op-section" aria-label="People and trip">.*?<\/section>/s.exec(html)?.[0].replace(/<svg.*?<\/svg>/gs, "") ?? "";
const head = (html: string) => /<header class="op-case-head">.*?<\/header>/s.exec(html)?.[0] ?? "";
/** The lists of an admin who may read drivers and cars. */
const LISTED = {
  drivers: [{ id: "drv_1", name: "Listed Name", phone: "", zoneId: ZONE_A, status: "active" }],
  vehicles: [{ id: "veh_1", name: "", phone: "", zoneId: ZONE_A, status: "active", driverId: "drv_1", plate: "OLD999", make: "Kia", model: "Niro" }],
};

test("the case's own driver facts are on the card with an empty drivers list", async () => {
  const { draw, done } = await bundle();
  try {
    const html = draw("/incidents?case=inc_1", lists(incident({ driver: FACTS })));
    assert.match(people(html), /Driver Anna Berg</);
    assert.match(people(html), /Car ABC123 · Volvo V60, Black</);
    assert.match(head(html), /driver Anna Berg/);
    assert.doesNotMatch(people(html), /href="\/(drivers|vehicles)\//, "no link to pages this admin may not open");
  } finally {
    done();
  }
});

test("with the drivers list too: the case's facts, and the links to the driver and the car", async () => {
  const { draw, done } = await bundle();
  try {
    const view = people(draw("/incidents?case=inc_1", lists(incident({ driver: FACTS }), LISTED)));
    assert.match(view, /href="\/drivers\/drv_1"[^>]*>Anna Berg</);
    // The listed car has another plate than the case's: the case's car, not a link to the other one.
    assert.match(view, /Car ABC123 · Volvo V60, Black</);
    assert.doesNotMatch(view, /OLD999|Kia/);
    const same = people(draw("/incidents?case=inc_1", lists(incident({ driver: { ...FACTS, plate: "OLD999" } }), LISTED)));
    assert.match(same, /href="\/vehicles\/veh_1"[^>]*>OLD999<\/a> · Volvo V60, Black</);
  } finally {
    done();
  }
});

test("a name without a car: the name only, never the car the lists have for that driver", async () => {
  const { draw, done } = await bundle();
  try {
    for (const driver of [{ name: "Anna Berg" }, { name: "Anna Berg", car: "", plate: "" }]) {
      for (const kind of ["sos", "ride_check"]) {
        const view = people(draw("/incidents?case=inc_1", lists(incident({ kind, driver }), LISTED)));
        assert.match(view, />Anna Berg</);
        assert.doesNotMatch(view, /Car |OLD999|Kia/);
      }
    }
  } finally {
    done();
  }
});

test("a case without driver facts (an older server): the lists as before; a list that could not be read says so", async () => {
  const { draw, done } = await bundle();
  try {
    const old = people(draw("/incidents?case=inc_1", lists(incident(), LISTED)));
    assert.match(old, /href="\/drivers\/drv_1"[^>]*>Listed Name</);
    assert.match(people(draw("/incidents?case=inc_1", lists(incident()))), /Driver not known</);
    const failed = { ...lists(incident()), failed: ["drivers"] } as unknown as Record<string, Row[]>;
    assert.match(people(draw("/incidents?case=inc_1", failed)), /Driver · drv_1: could not be read\.</);
    // The case's own facts need no list.
    const facts = { ...lists(incident({ driver: FACTS })), failed: ["drivers"] } as unknown as Record<string, Row[]>;
    assert.match(people(draw("/incidents?case=inc_1", facts)), /Driver Anna Berg</);
  } finally {
    done();
  }
});

test("a live event carries no driver facts: the ones known stay, for the same driver only", () => {
  const event = (more: Row = {}) => ({ eventId: "e", sequence: 2, kind: "incident_updated", incident: { ...INCIDENT, status: "investigating", version: 2, ...more } }) as unknown as IncidentFeedEvent;
  const known = new Map([["inc_1", { ...INCIDENT, driver: FACTS } as ServerIncident]]);
  const after = applyEvent(known, event()).get("inc_1")!;
  assert.deepEqual([after.driver, after.status, after.version], [FACTS, "investigating", 2]);
  assert.equal(applyEvent(known, event({ driverId: "drv_2" })).get("inc_1")!.driver, undefined);
});
