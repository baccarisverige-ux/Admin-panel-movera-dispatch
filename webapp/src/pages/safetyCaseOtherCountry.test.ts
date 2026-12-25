import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { marketZoneIds } from "../markets/markets.ts";

/**
 * Incidents (live): a case of another country than the one in the top bar, opened from the SOS alarm (`?case=`), is on
 * screen with its own zone, clock, safety rules, driver, rider and trip, and can be taken. The list and the counts of
 * the chosen country do not count it. SafetyPage is bundled with esbuild and drawn with react-dom/server; the records
 * come from `lists`, keyed "name" (the top bar's scope) or "name|zone" (read for that zone, from a filled query cache;
 * the top-bar hook must never be asked for another zone: it would change the country the top bar remembers).
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const ZONE_A = marketZoneIds("SE")[0]!;
const ZONE_B = marketZoneIds("TN")[0]!;
type Row = Record<string, unknown>;
/** `limits`: GET /admin/incidents/settings?country= per country, already read. */
type Draw = (path: string, lists: Record<string, Row[]>, slices?: Record<string, unknown>, limits?: Record<string, unknown>) => string;

async function bundle(): Promise<{ draw: Draw; done: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), "safety-case-"));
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
export const useRecords = (name, scope, options = {}) => { if (scope) throw new Error("the top-bar hook was asked for zone " + scope); return ({ data: options.enabled === false ? undefined : globalThis.__safety.lists[name] ?? [], isLoading: false, isFetching: false, error: null, dataUpdatedAt: 0 }); };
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

const sos = (id: string, zoneId: string, more: Row = {}): Row => ({ id, name: `rider-${id}`, riderId: `rider-${id}`, phone: "", zoneId, status: "queued", kind: "sos", severity: "critical", live: true, tripId: `trip-${id}`, driverId: `driver-${id}`, createdAt: "2026-07-01T10:00:00Z", carLat: 1, carLng: 1, carAt: new Date().toISOString(), ...more });
const person = (id: string, name: string, zoneId: string): Row => ({ id, name, phone: "", zoneId, status: "active" });
const CASE_A = sos("inc_a", ZONE_A);
const CASE_B = sos("inc_b", ZONE_B);
const LISTS: Record<string, Row[]> = {
  openIncidents: [CASE_A], incidents: [CASE_A], "incidentById:inc_b": [CASE_B],
  drivers: [person("driver-inc_a", "Driver A", ZONE_A)], [`drivers|${ZONE_B}`]: [person("driver-inc_b", "Driver B", ZONE_B)],
  riders: [person("rider-inc_a", "Rider A", ZONE_A)], [`riders|${ZONE_B}`]: [person("rider-inc_b", "Rider B", ZONE_B)],
  trips: [person("trip-inc_a", "rider-inc_a", ZONE_A)], [`trips|${ZONE_B}`]: [person("trip-inc_b", "rider-inc_b", ZONE_B)],
};
const article = (html: string) => /<article class="op-case-view.*?<\/article>/s.exec(html)?.[0] ?? "";
const aside = (html: string) => /<aside.*?<\/aside>/s.exec(html)?.[0] ?? "";

test("a case of another country opens with its own driver, rider, trip and clock, and can be taken", async () => {
  const { draw, done } = await bundle();
  try {
    const html = draw("/incidents?case=inc_b", LISTS);
    assert.doesNotMatch(html, /not found/);
    const view = article(html);
    assert.match(view, /aria-label="Case inc_b"/);
    assert.match(view, new RegExp(`data-command="admin\\.safety\\.take" data-target="inc_b" data-scope="${ZONE_B}">`), "Take works on this case, in its own zone");
    assert.match(view, new RegExp(`data-command="admin\\.incident\\.level" data-target="inc_b" data-scope="${ZONE_B}"`));
    assert.match(view, /href="\/drivers\/driver-inc_b"[^>]*>Driver B</);
    assert.match(view, /href="\/riders\/rider-inc_b"[^>]*>Rider B</);
    assert.match(view, /href="\/trips\/trip-inc_b"[^>]*>trip-inc_b</);
    // 10:00 UTC in July: 11:00 in Tunis (the case), 12:00 in Stockholm (the top bar).
    assert.match(view, /opened [^<]*11:00/, "the case's own clock");
    assert.doesNotMatch(view, /12:00/);
  } finally {
    done();
  }
});

test("the time limits of a case are its own country's: the level line and Late", async () => {
  const { draw, done } = await bundle();
  try {
    const opened = { createdAt: new Date(Date.now() - 5 * 60_000).toISOString() };
    const lists = { ...LISTS, "incidentById:inc_b": [{ ...CASE_B, ...opened }], openIncidents: [{ ...CASE_A, ...opened }], incidents: [{ ...CASE_A, ...opened }] };
    const limits = (takeMin: number) => ({ limits: { critical: { takeMin, solveMin: 99 }, high: { takeMin: 200, solveMin: 300 }, low: { takeMin: 400, solveMin: 500 } } });
    const topBar = { incidentOps: { draftRev: 1, cases: {}, calls: [], settings: limits(2) } };
    const perCountry = { SE: limits(2), TN: limits(45) };
    const other = article(draw("/incidents?case=inc_b", lists, topBar, perCountry));
    assert.match(other, /Take within 45 min, solve within 99 min\./);
    assert.doesNotMatch(other, /op-late-banner/, "5 minutes old: not late with its own country's 45 minutes");
    const own = article(draw("/incidents?case=inc_a", lists, topBar, perCountry));
    assert.match(own, /Take within 2 min, solve within 99 min\./);
    assert.match(own, /op-late-banner/);
  } finally {
    done();
  }
});

test("the list and the counts of the chosen country leave the other country's case out", async () => {
  const { draw, done } = await bundle();
  try {
    const html = draw("/incidents?case=inc_b", LISTS);
    assert.match(aside(html), /inc_a/);
    assert.doesNotMatch(aside(html), /inc_b/);
    assert.match(html, /1 unclaimed SOS incidents/);
  } finally {
    done();
  }
});

test("a case of the chosen country is as before, also an older one read by id", async () => {
  const { draw, done } = await bundle();
  try {
    const own = article(draw("/incidents?case=inc_a", LISTS));
    assert.match(own, /href="\/drivers\/driver-inc_a"[^>]*>Driver A</);
    assert.match(own, /opened [^<]*12:00/);
    const old = sos("inc_old", ZONE_A, { status: "resolved", driverId: "driver-inc_a" });
    const html = draw("/incidents?case=inc_old", { ...LISTS, "incidentById:inc_old": [old] });
    assert.match(article(html), /aria-label="Case inc_old"/);
    assert.match(article(html), /Driver A/);
    assert.match(aside(html), /inc_old/, "it stays in the list, as before");
    // No case in the address: the first of the list; a case that is nowhere: not found.
    assert.match(article(draw("/incidents", LISTS)), /aria-label="Case inc_a"/);
    assert.match(draw("/incidents?case=inc_nope", LISTS), /Case inc_nope not found\./);
  } finally {
    done();
  }
});
