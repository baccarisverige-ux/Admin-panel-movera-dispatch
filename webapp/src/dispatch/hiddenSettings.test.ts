import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { CountryDispatch, DispatchBook, TabId, ZoneDispatch } from "./rules.ts";

/**
 * Owner 2026-12-25 ("hide the dead settings ... nothing deleted"): a setting that no document carries and nobody reads
 * is not shown on the live page. The real pages are bundled with esbuild and drawn with react-dom/server, once as the
 * live page and once as the demo. Each row carries its info id (data-info), so a row that is not drawn has no id.
 */
const here = fileURLToPath(new URL(".", import.meta.url));

type Pages = {
  setLiveData: (on: boolean) => void;
  tab: (tab: TabId, zone: ZoneDispatch, country: CountryDispatch) => string;
  features: () => string;
  rules: typeof import("./rules.ts");
  search: typeof import("./featureIndex.ts").searchFeatures;
};

const dir = mkdtempSync(join(tmpdir(), "hidden-settings-"));
after(() => rmSync(dir, { recursive: true, force: true }));

async function load(): Promise<Pages> {
  const out = join(dir, "pages.mjs");
  const { build } = await import("esbuild");
  await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router";
import { ZoneSettings } from "./ZoneSettings.tsx"; import { AllFeaturesView } from "./AllFeaturesView.tsx";
export { setLiveData } from "../live/realData.ts"; export * as rules from "./rules.ts"; export { searchFeatures as search } from "./featureIndex.ts";
const page = (node) => renderToStaticMarkup(h(MemoryRouter, null, node));
const noop = () => undefined;
export const tab = (tab, zone, country) => page(h(ZoneSettings, { tab, zone, country, onChange: noop, onCountry: noop, countryName: "Sweden", countryId: "SE", airport: false, zoneName: "Zone", symbol: "kr", busy: 1,
  disabled: false, isSuper: true, money: (v) => v + " kr", groups: [], commission: { pct: 20, steps: [] }, sampleFare: 200, waitBases: [], onWaitAllZones: () => 0, otherZones: [], onCopyCancelFees: noop, feeCategories: [], feeTab: "live", onFeeTab: noop, onOpenCancelFees: noop }));
export const features = () => page(h(AllFeaturesView, { zoneId: "" }));`,
      resolveDir: here, loader: "tsx",
    },
    bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
    loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    plugins: [{
      // As Vite: .ts before .tsx, upper and lower case apart (commissionSteps.ts and CommissionSteps.tsx are two files).
      name: "pages",
      setup(b) {
        // The map needs a browser; it is not part of this check.
        b.onResolve({ filter: /\/BonusAreaMap$/ }, () => ({ path: "map", namespace: "none" }));
        b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export const BonusAreaMap = () => null;", loader: "js" }));
        b.onResolve({ filter: /^\.\.?\// }, (args) => {
          const base = resolve(args.resolveDir, args.path);
          const path = [`${base}.ts`, `${base}.tsx`].find((file) => existsSync(file));
          return path ? { path } : undefined;
        });
      },
    }],
  });
  return (await import(pathToFileURL(out).href)) as Pages;
}
const pages = await load();
const { rules } = pages;
const ZONE = "Z001";

/** Runs with the live page's rules, and always goes back to the demo. */
function live<T>(run: () => T): T {
  pages.setLiveData(true);
  try {
    return run();
  } finally {
    pages.setLiveData(false);
  }
}
const zoneNow = (): ZoneDispatch => rules.liveRules(rules.emptyDispatchBook(), ZONE);
const country = (): CountryDispatch => rules.liveCountry(rules.emptyDispatchBook(), "SE");
const infos = (html: string): Set<string> => new Set([...html.matchAll(/data-info="([^"]+)"/g)].map((match) => match[1]!));
const draw = (tab: TabId, zone = zoneNow()): Set<string> => infos(pages.tab(tab, zone, country()));
const publishOf = (book: DispatchBook, next: ZoneDispatch) => rules.publish(book, { [ZONE]: next }, {}, [ZONE], "A1", "2026-12-25T10:00:00.000Z", "", { direct: true });

/** The rows are gone on live, still there in the demo, and the kept neighbours are drawn on live. */
function checkTab(tab: TabId, hidden: readonly string[], kept: readonly string[]) {
  const demo = draw(tab);
  const onLive = live(() => draw(tab));
  assert.deepEqual(hidden.filter((id) => !demo.has(id)), [], "the demo keeps them");
  assert.deepEqual(hidden.filter((id) => onLive.has(id)), [], "not drawn on the live page");
  assert.deepEqual(kept.filter((id) => !onLive.has(id)), [], "the kept neighbours are drawn on the live page");
}

test("checks before a driver gets a request: the live page does not show the card; the Rider PIN and the ride check stay", () => {
  checkTab("safety", ["dispatch.zone.lowestRating", "dispatch.zone.overTheCancelRateLimit", "dispatch.zone.doNotMatchList", "dispatch.zone.womenOnlyRides"],
    ["dispatch.zone.riderPinBeforeStart", "dispatch.zone.wrongTriesBeforeLock", "dispatch.zone.ridersCanShareALiveTripLink"]);
  const html = live(() => pages.tab("safety", zoneNow(), country()));
  for (const words of ["Checks before a driver gets a request", "Women-only rides", "Do not match list"]) assert.ok(!html.includes(words), words);
});

test("checks before a driver gets a request: not counted, not listed, not in the way of a publish, and kept as stored", () => {
  const book = rules.emptyDispatchBook();
  const before = zoneNow();
  const womenOnly = { ...before, safety: { ...before.safety, womenOnly: !before.safety.womenOnly, minRating: true, ratingBelow: 9 } };
  assert.ok(rules.changeLines(before, womenOnly).length >= 2, "the demo lists them");
  live(() => {
    assert.deepEqual(rules.changeLines(before, womenOnly), []);
    assert.deepEqual(rules.pendingChanges(book, { [ZONE]: womenOnly }, [ZONE]), []);
    assert.deepEqual(rules.zoneIssues({ ...before, safety: womenOnly.safety }), rules.zoneIssues(before), "no message about a row that is not shown");
    // Another change is published: its own line only, and the stored checks are what they were.
    const done = publishOf(book, { ...womenOnly, longTripKm: before.longTripKm + 5 });
    assert.equal(done.error, undefined);
    assert.equal(done.book.versions[0]!.lines.length, 1);
    assert.deepEqual(rules.liveRules(done.book, ZONE).safety, before.safety);
    // Copy to other zones and presets leave the target's own stored checks.
    assert.deepEqual(rules.copyParts(womenOnly, before, ["safety"]).safety, before.safety);
    for (const preset of rules.BUILT_IN_PRESETS) assert.deepEqual(rules.applyPreset(womenOnly, preset, "SE").safety, womenOnly.safety, preset.name);
  });
});

test("checks before a driver gets a request: the settings search does not find or count them on live", () => {
  const phrase = "Checks before a driver gets a request";
  assert.ok(pages.features().includes(phrase));
  live(() => {
    assert.ok(!pages.features().includes(phrase));
    assert.ok(!pages.search("").some((entry) => entry.id === "checks"));
    const [, shown, all] = /(\d+) of (\d+)/.exec(pages.features())!;
    assert.equal(shown, all);
    assert.equal(Number(all), pages.search("").length);
  });
});
