import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { CountryDispatch, DispatchBook, TabId, ZoneDispatch } from "./rules.ts";
import type { ZoneBook } from "../pricing/zonePricing.ts";

/**
 * Owner 2026-12-25: a setting that is not in use yet is not shown on the live page. The real pages are bundled with
 * esbuild and drawn with react-dom/server, once as the live page and once as the demo. Each row carries its info id
 * (data-info), so a row that is not drawn has no id.
 */
const here = fileURLToPath(new URL(".", import.meta.url));

type Pages = {
  setLiveData: (on: boolean) => void;
  tab: (tab: TabId, zone: ZoneDispatch, country: CountryDispatch) => string;
  features: () => string;
  popup: (zone: ZoneDispatch) => string;
  routes: (book: ZoneBook) => string;
  copyZones: () => string;
  testRide: (book: ZoneBook) => string;
  pricing: typeof import("../pricing/zonePricing.ts");
  rules: typeof import("./rules.ts");
  search: typeof import("./featureIndex.ts").searchFeatures;
  apps: typeof import("../config/appConfigs.ts");
  docs: typeof import("../live/configDocs.ts");
};

const dir = mkdtempSync(join(tmpdir(), "hidden-settings-"));
after(() => rmSync(dir, { recursive: true, force: true }));

async function load(): Promise<Pages> {
  const out = join(dir, "pages.mjs");
  const { build } = await import("esbuild");
  await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { MemoryRouter } from "react-router"; import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ZoneSettings } from "./ZoneSettings.tsx"; import { AllFeaturesView } from "./AllFeaturesView.tsx"; import { ReservationDriverPreview } from "./Previews.tsx";
import { FixedRoutes } from "../pricing/FeesPanel.tsx"; import { CopyZones } from "../pricing/CopyZones.tsx"; import { TestRide } from "../pricing/TestRide.tsx"; import { BUILT_IN_CATEGORIES as categories } from "../pricing/zonePricing.ts";
export { setLiveData } from "../live/realData.ts"; export * as rules from "./rules.ts"; export { searchFeatures as search } from "./featureIndex.ts";
export * as apps from "../config/appConfigs.ts"; export * as pricing from "../pricing/zonePricing.ts"; export * as docs from "../live/configDocs.ts";
const page = (node) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, node)));
const noop = () => undefined;
export const tab = (tab, zone, country) => page(h(ZoneSettings, { tab, zone, country, onChange: noop, onCountry: noop, countryName: "Sweden", countryId: "SE", airport: false, zoneName: "Zone", symbol: "kr", busy: 1,
  disabled: false, isSuper: true, money: (v) => v + " kr", groups: [], commission: { pct: 20, steps: [] }, sampleFare: 200, waitBases: [], onWaitAllZones: () => 0, otherZones: [], onCopyCancelFees: noop, feeCategories: [], feeTab: "live", onFeeTab: noop, onOpenCancelFees: noop }));
export const popup = (zone) => page(h(ReservationDriverPreview, { zone, country: "SE", money: (v) => v + " kr" }));
export const routes = (book) => page(h(FixedRoutes, { currency: "SE", categories, routes: book.routes, problems: [], canEdit: true, zoneId: "Z001", onChange: noop }));
export const copyZones = () => page(h(CopyZones, { fromZoneId: "Z001", fromName: "Zone", allowed: () => true, onCopy: noop, onClose: noop }));
export const testRide = (book) => page(h(TestRide, { zoneName: "Zone", currency: "SE", categories, book, liveSurge: 1, draft: false, onClose: noop }));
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
        // The map needs a browser and Waiting at pickup and the booking policy need the server; they are not part of this check.
        b.onResolve({ filter: /\/(BonusAreaMap|PickupWaitCard|BookingPolicy)$/ }, (args) => ({ path: args.path.split("/").pop()!, namespace: "none" }));
        b.onLoad({ filter: /.*/, namespace: "none" }, (args) => ({ contents: `export const ${args.path === "BookingPolicy" ? "BookingPolicyCard" : args.path} = () => null;`, loader: "js" }));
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

/** Everything the admin sends from a book: the dispatch document and the rider and driver app documents of the zone. */
function sent(book: DispatchBook): unknown {
  const state = pages.apps.appConfigState({ now: "2026-12-25T00:00:00.000Z", dispatch: book });
  return structuredClone({ dispatch: pages.docs.dispatchDocumentOf(rules.liveRules(book, ZONE), ZONE, null), rider: pages.apps.riderAppConfig(ZONE, state), driver: pages.apps.driverAppConfig(ZONE, state) });
}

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

/** Every hidden value of the zone set to something else than its default. */
function otherHidden(zone: ZoneDispatch): ZoneDispatch {
  return {
    ...zone,
    safety: { minRating: !zone.safety.minRating, ratingBelow: 3.1, maxCancel: !zone.safety.maxCancel, doNotMatch: !zone.safety.doNotMatch, womenOnly: !zone.safety.womenOnly },
    batching: { on: true, seconds: 99, fromRatio: 99 },
    favourite: { ...zone.favourite, waitSec: 59 },
    extras: zone.extras.map((extra) => ({ ...extra, on: !extra.on, badge: !extra.badge })),
    stops: { ...zone.stops, perStop: 9999 },
    driverCancel: { on: true, commissionCutPct: 99 },
    riderCancel: { ...zone.riderCancel, priority: !zone.riderCancel.priority, priorityMin: 59 },
    airport: { ...zone.airport, on: true, order: "best", maxQueueMin: 9999 },
    goingHome: { on: !zone.goingHome.on, perDay: 9, maxOffDeg: 89 },
    fairness: { ...zone.fairness, idleBoost: !zone.fairness.idleBoost, hourCap: !zone.fairness.hourCap, skips: 9 },
    decline: { ...zone.decline, on: true, pauseAfter: 9, farPickupKm: 29 },
  };
}

test("best driver: Smart waiting and the wait for a favourite are not shown on live; the other rows stay", () => {
  checkTab("best", ["dispatch.zone.smartWaiting", "dispatch.zone.collectFor", "dispatch.zone.startsWhenBusyLevelIsAt", "dispatch.zone.waitForThem"],
    ["dispatch.zone.favouriteDrivers", "dispatch.zone.upTo", "dispatch.zone.onExclusive", "dispatch.zone.finishesWithin", "dispatch.zone.neighbourZones", "dispatch.zone.searchSteps"]);
});

test("rides & stops: the hidden rows are not shown on live; Long trip from, Stops and Rider cancels stay", () => {
  const extras = ["child_seat", "pet", "wheelchair", "luggage"].map((id) => `dispatch.zone.extra.${id}`);
  checkTab("rides", [...extras, "dispatch.zone.extraFeePerStop", "dispatch.zone.driverCancelsAfterAccepting", "dispatch.zone.lowerMoveraSCommissionOnThat", "dispatch.zone.driverGetsTheNextNearbyRequest",
    "dispatch.zone.airportQueue", "dispatch.zone.whoGetsTheRide", "dispatch.zone.longestTimeInTheQueue"],
  ["dispatch.res.longTripKm", "dispatch.zone.stops", "dispatch.zone.maxStops", "dispatch.zone.freeWaitAtEachStop", "dispatch.zone.riderCanChangeTheDestinationOr", "dispatch.zone.riderCancelsSmartCheck",
    "dispatch.zone.headingToThePickupAtLeast", "dispatch.zone.driverSShareOfTheCancel", "dispatch.zone.countsAsArrivedWithinM"]);
  const html = live(() => pages.tab("rides", zoneNow(), country()));
  // Long trip from can be typed in; its switch and badge change nothing, so they are not there, nor the help about drivers who "have it".
  const field = /<input[^>]*aria-label="Long trip from"[^>]*>/.exec(html)?.[0] ?? "";
  assert.ok(field && !field.includes("disabled"), field);
  for (const words of ["Special requests", "Only drivers who have it get the request", "Child seat", "Wheelchair"]) assert.ok(!html.includes(words), words);
  assert.ok(!html.includes(">Badge<"));
  assert.ok(pages.tab("rides", zoneNow(), country()).includes("Badge"), "the demo keeps the badge");
});

test("drivers: Going home, Fairness, Saying no and the cancel rate limit are not shown on live; Go offline automatically and the driving limit stay", () => {
  checkTab("drivers", ["dispatch.zone.goingHome", "dispatch.zone.timesPerDay", "dispatch.zone.boostDriversWhoWaited20Min", "dispatch.zone.capRidesPerHourForOne", "dispatch.zone.shortPauseAfterSkippingOffers",
    "dispatch.zone.sayingNo", "dispatch.zone.pauseAfterNoSInA", "dispatch.zone.itLowersTheAcceptanceRate", "dispatch.offerCard.cancelRateLimit"],
  ["dispatch.zone.liveConnection", "dispatch.zone.oneLiveConnectionPerDriverPhone", "dispatch.zone.restAfterLongWorkAllOf", "dispatch.zone.workHours", "dispatch.zone.blockGoingOnlineAtTheLimit"]);
  assert.ok(live(() => pages.tab("drivers", zoneNow(), country())).includes('data-testid="dx-moved-auto-offline"'));
});

test("the hidden zone settings are not counted, listed or in the way of a publish, and stay as stored", () => {
  const book = rules.emptyDispatchBook();
  const before = zoneNow();
  const other = otherHidden(before);
  assert.ok(rules.changeLines(before, other).length > 15, "the demo lists them");
  assert.ok(rules.zoneIssues(other).length > rules.zoneIssues(before).length, "the demo checks them");
  live(() => {
    assert.deepEqual(rules.changeLines(before, other), []);
    assert.deepEqual(rules.zoneIssues(other), rules.zoneIssues(before));
    const done = publishOf(book, { ...other, longTripKm: before.longTripKm + 5, favourite: { ...other.favourite, maxKm: before.favourite.maxKm + 1 } });
    assert.equal(done.error, undefined);
    assert.equal(done.book.versions[0]!.lines.length, 2);
    assert.deepEqual(rules.liveRules(done.book, ZONE), { ...before, longTripKm: before.longTripKm + 5, favourite: { ...before.favourite, maxKm: before.favourite.maxKm + 1 } });
    // Copy: the shown values come along, the hidden ones stay the target's own.
    const copied = rules.copyParts({ ...other, longTripKm: 77 }, before, ["best", "rides", "drivers", "safety"]);
    assert.deepEqual(copied, { ...before, longTripKm: 77 });
    for (const preset of rules.BUILT_IN_PRESETS) {
      const used = rules.applyPreset(other, preset, "SE");
      for (const part of ["batching", "extras", "airport", "goingHome", "fairness", "decline", "driverCancel"] as const) assert.deepEqual(used[part], other[part], `${preset.name}: ${part}`);
      assert.equal(used.favourite.waitSec, 59);
      assert.equal(used.stops.perStop, 9999);
      assert.equal(used.riderCancel.priorityMin, 59);
    }
  });
});

test("the cancel rate limit of the country: not listed on live, and it stops no publish", () => {
  const before = country();
  const other = { ...before, cancelRateLimitPct: 0 };
  assert.equal(rules.countryLines(before, other).length, 1);
  assert.ok(rules.countryIssues(other).length);
  live(() => {
    assert.deepEqual(rules.countryLines(before, other), []);
    assert.deepEqual(rules.countryIssues(other), []);
    assert.equal(rules.countryLines(before, { ...other, noShowDriverSharePct: before.noShowDriverSharePct - 1 }).length, 1);
  });
});

test("the settings search on live leaves the hidden rows out and names what is left", () => {
  live(() => {
    const ids = new Set(pages.search("").map((entry) => entry.id));
    for (const id of ["smart-waiting", "airport-queue", "going-home", "fairness", "saying-no", "driver-cancel", "cancel-rate"]) assert.ok(!ids.has(id), id);
    for (const id of ["stops", "favourite", "finishing", "rest", "rider-cancel-check", "auto-offline"]) assert.ok(ids.has(id), id);
    assert.deepEqual(pages.search("child seat").filter((entry) => entry.section.startsWith("Dispatch")), []);
    assert.ok(!pages.search("fee per stop").some((entry) => entry.id === "stops"));
    assert.deepEqual(pages.search("long trip from").map((entry) => entry.id), ["special-requests"]);
  });
  assert.equal(pages.search("child seat").some((entry) => entry.id === "special-requests"), true, "the demo finds it");
});

test("the documents are the same with the settings hidden: same book, same bytes", () => {
  for (const zone of [zoneNow(), otherHidden(zoneNow())]) {
    const book = { ...rules.emptyDispatchBook(), live: { [ZONE]: zone } };
    const demo = sent(book);
    assert.equal(JSON.stringify(live(() => sent(book))), JSON.stringify(demo));
  }
});

const withResv = (zone: ZoneDispatch, patch: Partial<ZoneDispatch["reservation"]>): ZoneDispatch => ({ ...zone, reservation: { ...zone.reservation, ...patch } });
/** The hidden reservation values set to something else, all valid. */
const OTHER_RESV = { homePopupTo: "zone", popupClosedExclusive: false, toRadar: false, radarBeforeMin: 9, onDriverCancel: "home", toExclusive: false } as const;

test("reservations: the Radar step, the choice after a driver cancels and the two Home popup rows are not shown on live; the sent rows stay", () => {
  checkTab("reservations", ["dispatch.res.whoSeesTheHomePopup", "dispatch.res.closedWithComesBackAsExclusive", "dispatch.res.alsoGoesToRadarTrips", "dispatch.res.ifTheDriverWhoTookIt", "dispatch.res.becomesAnExclusiveTrip"],
    ["dispatch.res.alsoShowAsTheHomePopup", "dispatch.res.startLookingForADriver", "dispatch.res.exclusiveMinutes", "dispatch.res.pauseScheduledRidesAfterLateCancels", "dispatch.res.aDriverSLateCancel"]);
  // Also when the stored switch is off: the minutes can always be changed.
  for (const toExclusive of [true, false]) {
    const html = live(() => pages.tab("reservations", withResv(zoneNow(), { toExclusive }), country()));
    const field = /<input[^>]*aria-label="Exclusive before pickup"[^>]*>/.exec(html)?.[0] ?? "";
    assert.ok(field && !field.includes("disabled"), `the minutes, switch ${toExclusive}: ${field}`);
    assert.ok(html.includes("The driver&#x27;s phone holds the card back until this many minutes before the ride."));
    assert.ok(!html.includes("Becomes an Exclusive trip on"), "no switch");
    assert.ok(/<input[^>]*aria-label="Home popup after booking"/.test(html));
    assert.ok(!html.includes("<b>Radar trips</b>"), "the step by step has no Radar step");
  }
  assert.ok(pages.tab("reservations", zoneNow(), country()).includes("<b>Radar trips</b>"), "the demo keeps the step");
});

test("reservations: the driver's phone preview on live says nothing about the hidden choices", () => {
  const zone = withResv(zoneNow(), { homePopup: true, homePopupTo: "zone", popupClosedExclusive: true, toExclusive: true, listTo: "category" });
  assert.ok(pages.popup(zone).includes("Shown to every online driver in the zone"));
  const html = live(() => pages.popup(zone));
  assert.ok(html.includes("Shown to the same drivers as the list"));
  assert.ok(!html.includes("come back as Exclusive"));
});

test("reservations: the hidden values are not listed, stop no publish and stay as they are live", () => {
  const book = rules.emptyDispatchBook();
  const before = zoneNow();
  assert.ok(rules.changeLines(before, withResv(before, OTHER_RESV)).length >= 5, "the demo lists them");
  live(() => {
    assert.deepEqual(rules.changeLines(before, withResv(before, OTHER_RESV)), []);
    // Shown values that are fine, with hidden ones the demo would stop on.
    for (const patch of [{ exclusiveBeforeMin: 10 }, { searchBeforeMin: 12, exclusiveBeforeMin: 11 }, { homePopup: false, onDriverCancel: "home" as const }, { toExclusive: false, onDriverCancel: "exclusive" as const }]) {
      assert.deepEqual(rules.zoneIssues(withResv(before, { toRadar: true, radarBeforeMin: 15, ...patch })), [], JSON.stringify(patch));
    }
    // The minutes are shown, so a wrong value stops the publish.
    assert.equal(rules.zoneIssues(withResv(before, { toExclusive: false, exclusiveBeforeMin: 181 })).length, 1);
    const minutes = before.reservation.exclusiveBeforeMin - 1;
    const next = withResv(before, { ...OTHER_RESV, exclusiveBeforeMin: minutes });
    const done = publishOf(book, next);
    assert.equal(done.error, undefined);
    assert.equal(done.book.versions[0]!.lines.length, 1);
    assert.deepEqual(rules.liveRules(done.book, ZONE), withResv(before, { exclusiveBeforeMin: minutes }));
    assert.deepEqual(rules.copyParts(next, before, ["reservations"]), withResv(before, { exclusiveBeforeMin: minutes }));
  });
});

test("the Exclusive minutes, the Home popup, the Radar minutes and the choice after a cancel are sent as stored", () => {
  const book = { ...rules.emptyDispatchBook(), live: { [ZONE]: withResv(zoneNow(), OTHER_RESV) } };
  const demo = JSON.stringify(sent(book));
  assert.equal(JSON.stringify(live(() => sent(book))), demo);
  for (const words of ['"radarBeforeMin":9', '"onDriverCancel":"home"', '"exclusiveBeforeMin":', '"homePopupAfterMin":']) assert.ok(demo.includes(words), words);
});

const OTHER_LATE = { lateWarn: false, lateEta: { on: false, toleranceMin: 40, checkEverySeconds: 5, reassignTo: "dispatch" } } as const;

// A3-1c (W2's NO on d7004b18, 27 Dec 2026): "Watch arrival time" is in use (the driver app reads reservations.lateEta and
// acts on it; it is the quick stop of L-W2-C1), so the live page shows it again, as today's live admin does. The late
// warning stays hidden.
test("running late: the late warning is not shown on live; Watch arrival time, its minutes, the offline rule and the take-back rows stay", () => {
  checkTab("reservations", ["dispatch.res.lateWarning"],
    ["dispatch.res.watchArrivalTime", "dispatch.res.giveTheRideTo", "dispatch.res.offlineDriverLosesTheRide", "dispatch.res.takeBackWhenLateMoreThan", "dispatch.res.notDrivingToTheRiderNotice", "dispatch.res.pauseScheduledRidesAfterLateCancels", "dispatch.res.aDriverSLateCancel"]);
  const html = live(() => pages.tab("reservations", zoneNow(), country()));
  for (const words of ["their arrival time is checked", "Running late example"]) assert.ok(html.includes(words), words);
  assert.ok(/<input[^>]*aria-label="Minutes late allowed"(?![^>]*disabled)[^>]*>/.test(html), "the minutes late allowed can be changed");
  assert.ok(/<input[^>]*aria-label="Offline driver loses the ride after"(?![^>]*disabled)[^>]*>/.test(html), "the offline minutes can be changed");
  assert.ok(pages.popup(zoneNow()).includes(">Late</button>"), "the demo preview has the late screen");
  assert.ok(!live(() => pages.popup(zoneNow())).includes(">Late</button>"), "the late warning screen stays hidden on live");
  const found = live(() => pages.search("running late").concat(pages.search("Offline driver loses")).map((entry) => entry.phrase));
  assert.ok(found.includes("Running late to a reservation pickup"), found.join());
});

test("running late: the hidden late warning is not listed and stays as stored; Watch arrival time is listed, checked and a publish really switches it off", () => {
  const before = zoneNow();
  assert.equal(before.reservation.lateEta.on, true, "on in the stored rules");
  const warnOff = withResv(before, { lateWarn: !before.reservation.lateWarn });
  const watchOff = withResv(before, { lateEta: { ...before.reservation.lateEta, on: false } });
  const other = withResv(before, OTHER_LATE);
  const stored = { ...rules.emptyDispatchBook(), live: { [ZONE]: other } };
  const demo = JSON.stringify(sent(stored));
  assert.ok(demo.includes('"lateWarn":false') && demo.includes('"lateEta":{"on":false,"toleranceMin":40,"checkEverySeconds":5,"reassignTo":"dispatch"}'));
  live(() => {
    assert.equal(JSON.stringify(sent(stored)), demo, "sent as stored");
    assert.deepEqual(rules.changeLines(before, warnOff), [], "the late warning is not listed");
    assert.deepEqual(rules.changeLines(before, watchOff).length, 1, "Watch arrival time is listed");
    assert.notDeepEqual(rules.zoneIssues(withResv(before, { lateEta: { ...before.reservation.lateEta, toleranceMin: 40 } })), [], "its minutes are checked");
    // Off is really saved as off: the published rules and the driver document hold it.
    const done = publishOf(rules.emptyDispatchBook(), watchOff);
    assert.equal(done.error, undefined);
    assert.equal(done.book.versions[0]!.lines.length, 1);
    assert.equal(rules.liveRules(done.book, ZONE).reservation.lateEta.on, false);
    const driver = (sent(done.book) as { driver: { reservations: { lateEta: { on: boolean } } } }).driver;
    assert.equal(driver.reservations.lateEta.on, false, "the driver document says off");
    // The hidden late warning still keeps its stored value through a publish, a copy and the previews.
    const both = publishOf(rules.emptyDispatchBook(), withResv(watchOff, { lateWarn: !before.reservation.lateWarn, lateBackupAfterMin: 8 }));
    assert.equal(rules.liveRules(both.book, ZONE).reservation.lateWarn, before.reservation.lateWarn);
    assert.equal(rules.liveRules(both.book, ZONE).reservation.lateEta.on, false);
    assert.equal(rules.copyParts(other, before, ["reservations"]).reservation.lateWarn, before.reservation.lateWarn);
    assert.equal(rules.copyParts(other, before, ["reservations"]).reservation.lateEta.on, false, "Copy to other zones carries Watch arrival time");
  });
});

const route = (id: string, price: number) => ({ id, from: "Airport", to: "City", categoryId: "economy", price });
const pricingBook = (): ZoneBook => ({ ...pages.pricing.zoneBook(pages.pricing.emptyPricingStore(), ZONE), routes: [route("r1", 500)] });

test("Pricing: the fixed routes are not shown on live, nor in Copy to other zones and Test a ride", () => {
  const book = pricingBook();
  assert.ok(pages.routes(book).includes("Add fixed route"), "the demo keeps them");
  assert.ok(pages.copyZones().includes("Prices and fixed routes"));
  assert.ok(pages.testRide(book).includes("Quote fixed route"));
  live(() => {
    assert.equal(pages.routes(book), "");
    const copy = pages.copyZones();
    assert.ok(!copy.includes("fixed routes"));
    assert.ok(/<\/?[^>]*>Prices<|\/>Prices</.test(copy), "the prices can still be copied");
    assert.ok(!pages.testRide(book).includes("Quote fixed route"));
    assert.ok(pages.testRide(book).includes("Quote km"));
  });
});

test("Pricing: the stored fixed routes are sent as before, and are not listed, checked, copied or changed on live", () => {
  const { pricing, docs } = pages;
  const published = pricingBook();
  const store = { ...pricing.emptyPricingStore(), zones: { [ZONE]: published } };
  const now = pricing.zoneBook(store, ZONE);
  const other = { ...now, routes: [route("r1", 5000), route("r2", 0)] };
  const cats = store.categories;
  assert.equal(pricing.diffBooks(now, other, cats).length, 1, "the demo lists them");
  assert.ok(pricing.validateZoneBook(other, cats, now).length);
  const demo = JSON.stringify(docs.pricingDocumentOf(now, ZONE, null));
  assert.ok(demo.includes('"fixedRoutes":[{"id":"r1"'));
  live(() => {
    assert.equal(JSON.stringify(docs.pricingDocumentOf(now, ZONE, null)), demo);
    assert.deepEqual(pricing.diffBooks(now, other, cats), []);
    assert.deepEqual(pricing.validateZoneBook(other, cats, now), []);
    assert.deepEqual(pricing.largePriceChanges(now, other, cats), []);
    assert.equal(pricing.publishZones(store, { [ZONE]: other }, "A1", "", "2026-12-25T10:00:00.000Z").error, "Nothing to publish.");
    const fees = { ...other, fees: { ...other.fees, reservationFee: other.fees.reservationFee + 1 } };
    const done = pricing.publishZones(store, { [ZONE]: fees }, "A1", "", "2026-12-25T10:00:00.000Z");
    assert.equal(done.error, undefined);
    assert.equal(done.changes.length, 1);
    assert.deepEqual(pricing.zoneBook(done.store, ZONE).routes, now.routes);
    assert.deepEqual(pricing.copyInto(other, now, ["prices"]).routes, now.routes);
  });
});
