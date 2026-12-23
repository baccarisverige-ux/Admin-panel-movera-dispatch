import assert from "node:assert/strict";
import test from "node:test";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { currentLanguage, registerDictionary, setLanguage } from "../i18n/core.ts";
import { cancelBlock, cancelledBy } from "../trips/present.ts";
import { readFileSync } from "node:fs";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { cancelReasonsDefault } from "../dispatch/offers.ts";
import { bonusByKind, commissionBeforeBonus, driverBonusSettingLink, liveBonusLimits, approachOf, decodePolyline, canWaiveFee, distanceDisplay, driverPointOf, ETA_EVERY_SECONDS, etaIsStale, etaLine, etaMinutes, feeKindOf, feeStatusOf, formatDistance, isLiveWithDriver, owedByCurrency, owedText, reasonLine, reasonWords, tripMoney, walletByCurrency, walletText } from "./tripLive.ts";

/**
 * Driver group 5 (contract v0.18.7): the admin shows the server's ETA and distance as the apps do, the cancel fee in
 * words (which rule, paid or owed, the driver's share) and the rider's debt per currency.
 */
const fixture = JSON.parse(readFileSync(new URL("../../../contracts/fixtures/pickup_waiting.json", import.meta.url), "utf8")) as { distanceDisplay: { meters: number; unit: "km" | "m"; value: number }[] };

test("Q4: the distance display follows the contract's fixture cases (1 decimal km, 100 m steps, 10 m steps, never under 10 m)", () => {
  assert.ok(fixture.distanceDisplay.length >= 10, "the contract ships the cases");
  for (const item of fixture.distanceDisplay) assert.deepEqual(distanceDisplay(item.meters), { unit: item.unit, value: item.value }, `${item.meters} m`);
  assert.equal(formatDistance(3449, "sv-SE"), "3,4 km");
  assert.equal(formatDistance(3449, "en-GB"), "3.4 km");
  assert.equal(formatDistance(850, "fr-FR"), "800 m");
  assert.equal(formatDistance(3, "sv-SE"), "10 m");
});

test("Q4: minutes are rounded up and never under 1; the line reads as the apps show it; every 30 s; stale after 120 s", () => {
  assert.equal(etaMinutes(60), 1);
  assert.equal(etaMinutes(61), 2);
  assert.equal(etaMinutes(239), 4);
  assert.equal(etaMinutes(1), 1);
  assert.equal(etaLine({ etaSeconds: 230, distanceMeters: 1249, target: "pickup", at: "2026-10-31T10:00:00Z", source: "osrm" }, "sv-SE"), "4 min · 1,2 km");
  assert.equal(ETA_EVERY_SECONDS, 30);
  assert.equal(contract.pickupWaiting.eta.staleAfterSeconds, 120);
  const eta = { etaSeconds: 120, distanceMeters: 500, target: "pickup" as const, at: "2026-10-31T10:00:00Z", source: "estimate" as const };
  assert.equal(etaIsStale(eta, Date.parse("2026-10-31T10:01:59Z")), false);
  assert.equal(etaIsStale(eta, Date.parse("2026-10-31T10:02:01Z")), true);
  assert.equal(etaIsStale({ ...eta, source: "stale" }, Date.parse("2026-10-31T10:00:01Z")), true, "checker round 1: the server's own stale mark");
});

test("adminLiveRow: the car's position gives the map its point and the dashed way to the pickup, to the drop-off once on board", () => {
  const facts = { driverLocation: { lat: 59.33, lng: 18.06, measuredAt: "2026-10-31T10:00:00Z" }, eta: { etaSeconds: 120, distanceMeters: 500, target: "pickup" as const, at: "2026-10-31T10:00:00Z", source: "osrm" as const }, pickup: { lat: 59.34, lng: 18.07 }, dropoff: { lat: 59.65, lng: 17.92 } };
  // route-eta-2026-12-01 (owner 2026-12-01): never the straight car → target line; the server's road line of the leg only.
  assert.deepEqual(approachOf(facts), []);
  const road: [number, number][] = [[59.33, 18.06], [59.335, 18.062], [59.338, 18.068], [59.34, 18.07]];
  assert.deepEqual(approachOf({ ...facts, legLine: { target: "pickup", points: road } }), road);
  assert.deepEqual(approachOf({ ...facts, legLine: { target: "pickup", points: [road[0]!, road[3]!] } }), [], "a 2-point line is never drawn");
  assert.deepEqual(approachOf({ ...facts, eta: { ...facts.eta, target: "dropoff" }, legLine: { target: "pickup", points: road } }), [], "the other leg's line is not drawn");
  assert.deepEqual(approachOf({ ...facts, driverLocation: null }), []);
  assert.deepEqual(driverPointOf(facts, "Anna"), [{ id: "driver", label: "Anna", at: [59.33, 18.06], tone: "driver" }]);
  assert.deepEqual(driverPointOf({ driverLocation: null }, "Anna"), []);
  assert.equal(isLiveWithDriver("driver_to_pickup", "D1"), true);
  assert.equal(isLiveWithDriver("searching", null), false);
  assert.equal(isLiveWithDriver("completed", "D1"), false);
});

test("Q2 / Q6: the fee in words: which rule set it, paid or owed, and whether it can still be waived", () => {
  const noShow = { actor: "rider", reasonCode: "plans_changed", at: "2026-10-31T10:00:00Z", feeMinor: 6500, feeStatus: "owed", feeKind: "no_show", driverShareMinor: 5200, note: null };
  assert.equal(feeKindOf(noShow), "no_show");
  assert.equal(feeStatusOf(noShow), "owed");
  assert.equal(canWaiveFee(noShow), true);
  assert.equal(feeKindOf({ ...noShow, feeKind: null }), "cancel", "an older server without feeKind: the cancel fee");
  assert.equal(feeKindOf({ ...noShow, feeMinor: null }), null);
  assert.equal(feeStatusOf({ ...noShow, feeStatus: null }), null);
  assert.equal(canWaiveFee({ ...noShow, feeStatus: "waived" }), false);
  assert.equal(canWaiveFee({ ...noShow, feeMinor: 0 }), false);
  assert.equal(canWaiveFee(null), false);
  assert.equal(tripMoney(6500, "SEK"), "65,00 kr");
  assert.equal(tripMoney(650, "EUR"), "6,50 €");
  assert.equal(tripMoney(650, "XYZ"), "6.50 XYZ");
});

test("the cancel reason is shown in words: the admin's own title per language, never the raw code", () => {
  const base = cancelReasonsDefault();
  const book = { ...base, noShow: { ...base.noShow, title: { ...base.noShow.title, sv: "Kunden kom inte" } } };
  assert.equal(reasonWords("rider_no_show", book, "en"), "Rider did not arrive");
  assert.equal(reasonWords("rider_no_show", book, "sv"), "Kunden kom inte");
  assert.equal(reasonWords("rider_no_show", book, "fr"), "Rider did not arrive", "an empty language falls back to English");
  assert.equal(reasonWords("admin_safety_review_now", null, "en"), "Safety review now", "an unknown code reads as words");
  assert.equal(reasonWords("", book, "en"), "");
});

test("Q3: the rider's debt per currency: the server's list, else the one amount, never a sum across currencies", () => {
  const owed = owedByCurrency({ outstandingByCurrency: [{ amountMinor: 10000, currency: "SEK" }, { amountMinor: 1000, currency: "EUR" }], outstandingMinor: 10000, currency: "SEK" });
  assert.deepEqual(owed, [{ amountMinor: 10000, currency: "SEK" }, { amountMinor: 1000, currency: "EUR" }]);
  assert.equal(owedText(owed), "100,00 kr · 10,00 €");
  assert.deepEqual(owedByCurrency({ outstandingMinor: 4900, currency: "SEK" }), [{ amountMinor: 4900, currency: "SEK" }], "an older server: outstanding only");
  assert.deepEqual(owedByCurrency({ outstandingByCurrency: [], outstandingMinor: null, currency: "SEK" }), []);
  assert.deepEqual(owedByCurrency(null), []);
});

test("owner 2026-10-31: the driver bonus limits come from the server's country rules, else the contract default, never 0 by accident", () => {
  const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
  assert.deepEqual(liveBonusLimits({ driverBonus: { defaultLimit: sek(30000), hardMax: sek(100000) } }, "SE"), { limitMinor: 30000, hardMaxMinor: 100000 });
  assert.deepEqual(liveBonusLimits(null, "SE"), { limitMinor: 20000, hardMaxMinor: 100000 }, "no document: contract default 200 kr / 1000 kr");
  assert.deepEqual(liveBonusLimits({}, "FR"), { limitMinor: 2000, hardMaxMinor: 9500 }, "France in euro");
  assert.deepEqual(liveBonusLimits({ driverBonus: { defaultLimit: sek(500000), hardMax: sek(100000) } }, "SE"), { limitMinor: 100000, hardMaxMinor: 100000 }, "never over the hard max");
  assert.deepEqual(liveBonusLimits({ driverBonus: { defaultLimit: sek(0), hardMax: sek(100000) } }, "SE"), { limitMinor: 0, hardMaxMinor: 100000 }, "0 only when the admin set 0");
  assert.equal(driverBonusSettingLink("FR"), "/pricing?tab=extras&section=driver-bonus&focus=driverBonusLimit&country=FR");
  assert.equal(driverBonusSettingLink("SE", "Z002"), "/pricing?tab=extras&section=driver-bonus&focus=driverBonusLimit&country=SE&zone=Z002&scope=Z002");
});

test("G5 live test: a rider reason outside the dispatch book and who cancelled read in the admin's language", () => {
  registerDictionary("fr", fr);
  registerDictionary("sv", sv);
  assert.equal(reasonWords("something_else", null, "fr"), "Autre chose");
  assert.equal(reasonWords("something_else", null, "sv"), "Något annat");
  assert.equal(reasonWords("something_else", null, "en"), "Something else");
  setLanguage("fr");
  try {
    assert.equal(cancelledBy("cancelled_by_rider"), "Passager");
  } finally {
    setLanguage("en");
  }
});

test("G5 live re-test: the trip page reason line has no raw code for a known reason, and the cancel block is translated", () => {
  registerDictionary("fr", fr);
  registerDictionary("sv", sv);
  assert.equal(reasonLine("something_else", null, "fr"), "Autre chose");
  assert.equal(reasonLine("something_else", null, "sv"), "Något annat");
  assert.equal(reasonLine("something_else", null, "en"), "Something else");
  assert.equal(reasonLine("zz_unknown_code", null, "fr"), "Zz unknown code (zz_unknown_code)", "an unknown code keeps its code");
  setLanguage("fr");
  try {
    const block = cancelBlock("cancelled_by_rider") ?? "";
    assert.ok(!block.includes("Cannot cancel"), block);
    assert.ok(!block.includes("cancelled_by_rider"), block);
  } finally {
    setLanguage("en");
  }
});

test("G5 live re-test round 2: a book reason with only an English title reads in the UI language (FR page)", () => {
  registerDictionary("fr", fr);
  const book = cancelReasonsDefault();
  setLanguage("fr");
  try {
    assert.equal(reasonLine("something_else", book, currentLanguage()), "Autre chose");
  } finally {
    setLanguage("en");
  }
  assert.equal(reasonLine("something_else", book, currentLanguage()), "Something else");
});

test("owner bug 2026-11-01: Add money per kind of offer and Movera's commission counted once (SE and FR)", () => {
  const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
  const eur = (amountMinor: number) => ({ amountMinor, currency: "EUR" });
  // Exclusive 200 kr, radar 0: the server's driverBonus is the larger one.
  const se = { driverBonus: sek(20000), commission: sek(-15380), moveraKeepsNow: sek(-15380), driverBonusByKind: { exclusive: { ...sek(20000), priority: true }, radar: { ...sek(0), priority: false } } };
  assert.deepEqual(bonusByKind(se), { exclusiveMinor: 20000, radarMinor: 0 });
  // The owner's photo: commission 46,20 kr before the bonus; the box shows "Movera pays 153,80 kr more", not 353,80.
  assert.equal(commissionBeforeBonus(se), 4620);
  assert.equal(commissionBeforeBonus(se) - 20000, -15380);
  // An older server: one bonus for both kinds.
  assert.deepEqual(bonusByKind({ driverBonus: eur(500), commission: eur(300) }), { exclusiveMinor: 500, radarMinor: 500 });
  // A29 round 2 (FU-A29-1): without the server's moveraKeepsNow → "Not connected yet", never the stored commission.
  assert.ok(Number.isNaN(commissionBeforeBonus({ driverBonus: eur(500), commission: eur(300) })));
  assert.deepEqual(bonusByKind({}), { exclusiveMinor: 0, radarMinor: 0 });
});

test("fix job 6 (owner Q4): the wallet shows one balance per currency, never a sum; an older server's one amount still shows", () => {
  const facts = { walletByCurrency: [{ amountMinor: 6500, currency: "EUR" }, { amountMinor: 3000, currency: "SEK" }], walletMinor: 6500, currency: "EUR" };
  const balances = walletByCurrency(facts);
  assert.deepEqual(balances, [{ amountMinor: 6500, currency: "EUR" }, { amountMinor: 3000, currency: "SEK" }]);
  assert.equal(walletText(balances, "SEK"), `${tripMoney(6500, "EUR")} · ${tripMoney(3000, "SEK")}`);
  assert.deepEqual(walletByCurrency({ walletMinor: 4000, currency: "SEK" }), [{ amountMinor: 4000, currency: "SEK" }]);
  assert.equal(walletText(walletByCurrency({ walletByCurrency: [], walletMinor: 0, currency: "EUR" }), "EUR"), tripMoney(0, "EUR"));
});

test("route-eta-2026-12-01: Google polylines decode to the road points", () => {
  assert.deepEqual(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@"), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
});

test("route-eta-2026-12-01: the dashboard route is the server road line only, never a straight line", async () => {
  const { roadRouteOf } = await import("../dashboard/live.ts");
  const road: [number, number][] = [[59.33, 18.06], [59.335, 18.062], [59.338, 18.068], [59.34, 18.07]];
  const base = { pickup: { lat: 59.33, lng: 18.06 }, dropoff: { lat: 59.34, lng: 18.07 } };
  assert.equal(roadRouteOf({ id: "T1", liveTrip: { ...base, routeLine: road, legLine: null } } as never)?.path.length, 4);
  assert.equal(roadRouteOf({ id: "T1", liveTrip: { ...base, routeLine: [road[0]!, road[3]!] } } as never), null);
  assert.equal(roadRouteOf({ id: "T1", liveTrip: { ...base } } as never), null);
});

test("route-eta-2026-12-01: a newer ETA leg version than the read leg asks for a new read", async () => {
  const { legOutOfDate } = await import("./tripLive.ts");
  assert.equal(legOutOfDate({ etaLegVersion: 0 }), false);
  assert.equal(legOutOfDate({ etaLegVersion: 5, legLine: { target: "pickup", points: [], version: 5 } }), false);
  assert.equal(legOutOfDate({ etaLegVersion: 6, legLine: { target: "pickup", points: [], version: 5 } }), true);
  assert.equal(legOutOfDate({ etaLegVersion: 6, legLine: null }), true);
});

test("review round 3: along() never throws on an empty or one-point path", async () => {
  const { along } = await import("../dashboard/route.ts");
  // Fable round 4 (owner "Yes, OK" to reversing old tests): an empty path is null (was [0, 0]); callers skip it.
  assert.equal(along([], 0.5), null);
  assert.deepEqual(along([[59.3, 18.0]], 0.5), { point: [59.3, 18.0], index: 0 });
});

test("review round 3: the trip page ages the server ETA like the dashboard card", async () => {
  const { agedEtaSeconds } = await import("./tripLive.ts");
  const eta = { etaSeconds: 300, at: "2026-12-01T12:00:00Z" };
  assert.equal(agedEtaSeconds(eta, Date.parse("2026-12-01T12:00:30Z")), 270);
  // Fable round 5 (owner "Yes, OK" to reversing old tests): past 2 min it stops at 120 s aged (marked stale),
  // never jumps back to the value as sent (was 300).
  assert.equal(agedEtaSeconds(eta, Date.parse("2026-12-01T12:02:00Z")), 180);
  assert.equal(agedEtaSeconds(eta, Date.parse("2026-12-01T12:10:00Z")), 180, "older than 2 min: no jump back");
});

test("review round 3: map records take the road lines from the trip read", async () => {
  const { withRoadRecord } = await import("../trips/roadRecord.ts");
  const list = { id: "T1", liveTrip: { routeLine: null } } as never;
  const read = { id: "T1", liveTrip: { routeLine: [[1, 1], [2, 2], [3, 3]] } } as never;
  assert.deepEqual((withRoadRecord(list, read) as { liveTrip: { routeLine: unknown } }).liveTrip.routeLine, [[1, 1], [2, 2], [3, 3]]);
  assert.equal(withRoadRecord(list, null), list);
});

test("review round 3: the re-route cap has its change-history label", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../dispatch/rules/changes.ts", import.meta.url), "utf8");
  // Fable round 7: the label is "Re-routes per trip" (was "Extra re-routes per trip").
  assert.ok(src.includes('"liveTraffic.roadLines.reroutesPerTrip": "Re-routes per trip"'));
});

test("review round 3: the re-route cap input reads, clamps and defaults (0..20, 8)", async () => {
  const { clampReroutes, reroutesOf, liveTrafficFromDoc, REROUTES_DEFAULT } = await import("../dispatch/rules/liveTraffic.ts");
  assert.equal(REROUTES_DEFAULT, 8);
  assert.equal(clampReroutes(25), 20);
  assert.equal(clampReroutes(-3), 0);
  assert.equal(reroutesOf({ on: true, maxCallsPerTrip: 4 }), 8);
  assert.equal(liveTrafficFromDoc({ liveTraffic: { on: true, roadLines: { on: true, maxCallsPerTrip: 4, reroutesPerTrip: 0 } } })?.roadLines?.reroutesPerTrip, 0);
  assert.equal(liveTrafficFromDoc({ liveTraffic: { on: true, roadLines: { on: true, maxCallsPerTrip: 4, reroutesPerTrip: 99 } } })?.roadLines?.reroutesPerTrip, undefined);
});

test("round 4: the Safety ride-check car in live mode is where the driver is, never a route fraction", async () => {
  const { rideCheckCarAt } = await import("../safety/rideCheckCar.ts");
  const path: [number, number][] = [[59.3, 18.0], [59.31, 18.01], [59.32, 18.02], [59.33, 18.03]];
  const driver: [number, number] = [59.25, 17.9];
  for (const trigger of ["far", "crash", "route", "stop"]) {
    assert.deepEqual(rideCheckCarAt({ live: true, path, trigger, driver, rider: [1, 1] }), driver, trigger);
  }
  // Fable round 5 (owner "Yes, OK"): no driver position in live mode: no car (was the rider's point).
  assert.equal(rideCheckCarAt({ live: true, path, trigger: "far", driver: null, rider: [59.2, 17.8] }), null);
  assert.notDeepEqual(rideCheckCarAt({ live: false, path, trigger: "far", driver, rider: [1, 1] }), driver, "demo keeps its story point");
});

test("round 4: dashboard card and trip page age the ETA the same way (stop at the 120 s stale limit)", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../dashboard/liveTrip.ts", import.meta.url), "utf8");
  assert.ok(src.includes("etaMinutes(agedEtaSeconds(facts.eta, Date.now()))"));
  assert.ok(!src.includes("Date.now() - Date.parse(facts.eta.at)"));
});

test("round 4: map callers skip an empty path (no [0, 0] car, no line)", async () => {
  const fs = await import("node:fs");
  const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
  const icons = read("../dashboard/mapIcons.ts");
  assert.equal((icons.match(/along\(/g) ?? []).length, (icons.match(/if \(!at\) return/g) ?? []).length);
  assert.ok(read("../dashboard/live.ts").includes("if (on) [lat, lng] = on.point;"));
  const map = read("../dashboard/DriversMap.tsx");
  assert.equal((map.match(/= along\(/g) ?? []).length, (map.match(/if \(at\) \{/g) ?? []).length);
});

test("round 5: live with no driver position: no car (never on the rider)", async () => {
  const { rideCheckCarAt } = await import("../safety/rideCheckCar.ts");
  assert.equal(rideCheckCarAt({ live: true, path: [[1, 1], [2, 2]], trigger: "far", driver: null, rider: [59.2, 17.8] }), null);
  assert.deepEqual(rideCheckCarAt({ live: false, path: null, trigger: "far", driver: null, rider: [59.2, 17.8] }), [59.2, 17.8], "demo");
});

test("round 5: live case with no position: position unknown, no zone-centre point", async () => {
  const { positions } = await import("../safety/cases.ts");
  const item = { id: "C1", zoneId: "Z001", country: "SE", driverId: "D1", raisedBy: "rider", phoneAt: null, carAt: null } as never;
  assert.deepEqual(positions(item, Date.now(), true), { rider: null, driver: null, secondsAgo: 0 });
  assert.notEqual(positions(item, Date.now(), false).rider, null, "demo keeps its point");
});

test("round 5: the dashboard card marks a stale ETA", async () => {
  const fs = await import("node:fs");
  const card = fs.readFileSync(new URL("../dashboard/TripCard.tsx", import.meta.url), "utf8");
  assert.ok(card.includes('trip.etaStale ? ` · ${tr("old position")}`'));
  const live = fs.readFileSync(new URL("../dashboard/liveTrip.ts", import.meta.url), "utf8");
  assert.ok(live.includes("etaStale: facts.eta ? etaIsStale(facts.eta, Date.now()) : false"));
});

test("e2e trip scenario (dashboard card): the server number aged after every ETA tick, marked stale past 120 s", async () => {
  const { agedEtaSeconds, etaIsStale, etaMinutes } = await import("./tripLive.ts");
  const t0 = Date.parse("2026-12-02T12:00:00Z");
  const tick = (s: number, etaSeconds: number, target: "pickup" | "dropoff") => ({ etaSeconds, distanceMeters: 1900, target, at: new Date(t0 + s * 1000).toISOString(), source: "google" as const });
  // accepted, re-route (new tick), driver change, boarded (drop-off), destination change.
  const steps = [tick(0, 300, "pickup"), tick(30, 420, "pickup"), tick(90, 360, "pickup"), tick(400, 900, "dropoff"), tick(460, 1020, "dropoff")];
  for (const eta of steps) {
    const now = Date.parse(eta.at) + 20_000;
    assert.equal(agedEtaSeconds(eta, now), eta.etaSeconds - 20, eta.at);
    assert.equal(etaMinutes(agedEtaSeconds(eta, now)), Math.ceil((eta.etaSeconds - 20) / 60));
    assert.equal(etaIsStale(eta, now), false);
    assert.equal(etaIsStale(eta, Date.parse(eta.at) + 121_000), true, "no tick for 2 min: stale");
    assert.equal(agedEtaSeconds(eta, Date.parse(eta.at) + 600_000), eta.etaSeconds - 120, "no jump back");
  }
});

// ANSWERS.md 2026-12-23 01:14 (server #475 a7569264): a booked ride of a blocked rider is cancelled by the system with
// the reason system_rider_blocked. The admin reads it in its own language, never the raw code; the book (Dispatch ›
// Cancel reasons) does not list it until the contract copy has it, so with and without the book.
test("system_rider_blocked: the trip page reason reads in en / sv / fr, without the code", () => {
  registerDictionary("fr", fr);
  registerDictionary("sv", sv);
  for (const book of [null, cancelReasonsDefault()]) {
    assert.equal(reasonLine("system_rider_blocked", book, "en"), "Rider blocked");
    assert.equal(reasonLine("system_rider_blocked", book, "sv"), "Resenären är spärrad");
    assert.equal(reasonLine("system_rider_blocked", book, "fr"), "Passager bloqué");
  }
});
