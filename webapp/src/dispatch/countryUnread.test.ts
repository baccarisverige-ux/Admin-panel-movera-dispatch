import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { market } from "../markets/markets.ts";
import { countryDefault, defaultZone, draftCountry, emptyDispatchBook, type CountryDispatch } from "./rules.ts";

/** What Dispatch shows of a country's own rules when they could not be read from the server. */
const NOTICE = /Could not be read from the server\. Nothing here is sent until it can be read\. Reload the page\./;

test("the rest card, the no-show share and the cancel reasons show the reason and no control when they were not read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "country-unread-"));
  const out = join(dir, "cards.mjs");
  try {
    const { build } = await import("esbuild");
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router"; import { AdminProviders } from "../api/AdminApiContext.tsx"; import { SessionContext } from "../auth/SessionContext.tsx"; import { ZoneSettings } from "./ZoneSettings.tsx"; import { PickupWaitCard } from "./PickupWaitCard.tsx"; import { CancelReasonsView } from "./CancelReasonsView.tsx"; const all = { ZoneSettings, PickupWaitCard, CancelReasonsView }; export const render = (name, props) => renderToStaticMarkup(createElement(AdminProviders, null, createElement(SessionContext.Provider, { value: { agent: null, agents: [], error: null } }, createElement(MemoryRouter, null, createElement(all[name], props)))));`, resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" }, loader: { ".css": "empty" }, banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); globalThis.self ??= globalThis;` },
      plugins: [{ name: "exact", setup(b) { b.onResolve({ filter: /^\.\.?\// }, (args) => { const exact = join(args.resolveDir, `${args.path}.ts`); return existsSync(exact) ? { path: exact } : undefined; }); } }],
    });
    const { render } = (await import(pathToFileURL(out).href)) as { render: (name: string, props: Record<string, unknown>) => string };
    const zone = defaultZone({ id: "Z001", kind: "operating" });
    const shown = (unread?: CountryDispatch["unread"]) => {
      const country: CountryDispatch = { ...countryDefault("SE"), ...(unread ? { unread } : {}) };
      const shared = { zone, country, onCountry() {}, onChange() {}, disabled: false, countryId: "SE", countryName: "Sweden", symbol: "kr", money: String, waitBases: [], onAllZones() {} };
      return { rest: render("ZoneSettings", { ...shared, tab: "drivers", zoneName: "Stockholm" }), share: render("PickupWaitCard", shared), reasons: render("CancelReasonsView", { market: market("SE"), country, onCountry() {}, canEdit: true }) };
    };
    const off = shown({ driver: true, rider: false });
    for (const html of Object.values(off)) assert.match(html, NOTICE);
    assert.doesNotMatch(off.rest, /Work hours before rest/);
    assert.doesNotMatch(off.share, /aria-label="Driver&#x27;s share of the no-show fee/);
    assert.doesNotMatch(off.reasons, /Rider not at pickup/);
    const rider = shown({ driver: false, rider: true });
    assert.match(rider.reasons, NOTICE);
    assert.doesNotMatch(rider.rest, NOTICE);
    const on = shown();
    for (const html of Object.values(on)) assert.doesNotMatch(html, NOTICE);
    assert.match(on.rest, /Work hours before rest/);
    assert.match(on.share, /aria-label="Driver&#x27;s share of the no-show fee/);
    assert.match(on.reasons, /Rider not at pickup/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a draft of the country's rules never hides that the server's could not be read", () => {
  const unread = { driver: true, rider: true };
  const book = { ...emptyDispatchBook(), countries: { SE: countryDefault("SE") }, liveCountries: { SE: { ...countryDefault("SE"), unread } } };
  assert.deepEqual(draftCountry(book, "SE").unread, unread);
  assert.equal(draftCountry({ ...book, countries: { SE: { ...countryDefault("SE"), unread } }, liveCountries: {} }, "SE").unread, undefined);
});
