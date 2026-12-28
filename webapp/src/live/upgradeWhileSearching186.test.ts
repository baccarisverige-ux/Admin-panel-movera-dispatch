import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dispatchDocumentOf } from "./configDocs.ts";
import { rulesOfDispatch } from "./dispatchDoc.ts";
import { zoneDefault } from "../dispatch/rules/defaults.ts";
import { tripFacts } from "./liveAdminApi.ts";
import { upgradeCategoriesOf, upgradeIssues, upgradeOfferDefault, upgradeOfferOf, upgradeStepOf } from "../dispatch/upgradeOffer.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import type { Trip } from "./types.ts";

/**
 * Contract v0.18.186 (contract.json#upgradeWhileSearching; owner 2026-11-29 "Everything now", upgrade rule, correction
 * "Premium ask to add money"): Dispatch › Upgrade while searching (on, offer valid, the ladder per category, per zone)
 * and the trip page line "Upgraded while searching". Fails on main (no upgradeOffer, no TripProjection.upgrade).
 */
const C = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8"));
const CARD = readFileSync(new URL("../dispatch/OfferSettings.tsx", import.meta.url), "utf8");
const ZONE = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
const TRIP_PAGE = readFileSync(new URL("../pages/TripPage.tsx", import.meta.url), "utf8");

test("the admin carries contract 0.18.186 and the owner's ladder defaults (Premium = add price)", () => {
  assert.equal(C.version, "0.18.336.1");
  const d = upgradeOfferDefault();
  assert.deepEqual(d, { on: true, validitySeconds: 30, ladder: { economy: "priority", comfort: "premium", xl: "raise", child_seat: "raise", premium: "raise" } });
  assert.equal(upgradeStepOf(d, "electric"), "next");
});

test("the server document is read and written back with the upgrade offer; bad parts keep the default", () => {
  const read = upgradeOfferOf({ on: false, validitySeconds: 45, ladder: { economy: "comfort", pet: "none", bad: 3 } });
  assert.deepEqual(read, { on: false, validitySeconds: 45, ladder: { economy: "comfort", comfort: "premium", xl: "raise", child_seat: "raise", premium: "raise", pet: "none" } });
  assert.equal(upgradeOfferOf({ validitySeconds: 500 }).validitySeconds, 30);
  const zone = rulesOfDispatch({ upgradeOffer: { on: true, validitySeconds: 60, ladder: { economy: "next" } } } as never, null, zoneDefault("Z001"));
  assert.equal(zone.upgradeOffer?.validitySeconds, 60);
  const doc = dispatchDocumentOf(zone, "Z001", null) as { upgradeOffer: { validitySeconds: number; ladder: Record<string, string> } };
  assert.equal(doc.upgradeOffer.validitySeconds, 60);
  assert.equal(doc.upgradeOffer.ladder["economy"], "next");
  assert.deepEqual(upgradeIssues({ ...upgradeOfferDefault(), validitySeconds: 5 }), ["Upgrade offer valid: 10 to 120 seconds."]);
});

test("Dispatch shows the Upgrade while searching card; every text has sv and fr", () => {
  assert.match(CARD, /export function UpgradeOfferCard/);
  assert.match(CARD, /data-testid="dx-upgrade-offer"/);
  assert.match(ZONE, /<UpgradeOfferCard /);
  for (const k of ["Upgrade while searching", "Offer valid (s)", "Next higher price", "Add price (same category)", "No offer", "Upgraded while searching"] as const) {
    assert.equal((en as Record<string, string>)[k], k);
    assert.ok((sv as Record<string, string>)[k] && (sv as Record<string, string>)[k] !== k, "sv " + k);
    assert.ok((fr as Record<string, string>)[k] && (fr as Record<string, string>)[k] !== k, "fr " + k);
  }
});

test("trip facts: the server's TripProjection.upgrade shows on the trip page", () => {
  const base = { tripId: "trp_1", status: "searching", version: 3, zoneId: "Z001", categoryId: "priority", kind: "live", pickup: { address: "A", lat: 59.3, lng: 18 }, dropoff: { address: "B", lat: 59.31, lng: 18.01 }, stops: [], fare: { amountMinor: 30000, currency: "SEK" }, paymentMethod: "cash", updatedAt: "2026-11-29T10:00:00Z" };
  assert.deepEqual(tripFacts({ ...base, upgrade: { fromCategoryId: "economy", toCategoryId: "priority", at: "2026-11-29T10:00:00Z" } } as unknown as Trip).upgrade, { fromCategoryId: "economy", toCategoryId: "priority", at: "2026-11-29T10:00:00Z" });
  assert.equal(tripFacts(base as unknown as Trip).upgrade, null);
  assert.match(TRIP_PAGE, /data-testid="trip-upgrade"/);
});

test("the ladder lists the zone's real catalog (admin-added types too), the seed only without one", () => {
  const zone = [{ id: "economy", label: "Movera" }, { id: "van_plus", label: "Van Plus" }];
  assert.deepEqual(upgradeCategoriesOf(zone).map((c) => c.id), ["economy", "van_plus"]);
  assert.deepEqual(upgradeCategoriesOf([]).map((c) => c.id), C.categories.seed);
  assert.match(CARD, /categories=\{feeCategories\}|upgradeCategoriesOf\(categories\)/);
  assert.match(ZONE, /<UpgradeOfferCard [^>]*categories=\{feeCategories\}/);
});

test("v0.18.191 (owner 2026-11-30 'Also can show at any Time when try to cancel'): the card help says the cancel sheet shows the offer at any time", () => {
  assert.equal(C.cancelFreeAnyTime.since, "0.18.191");
  assert.match(CARD, /When the rider opens Cancel, the offer shows at any time\./);
  const key = "While a pay-in-car ride is still searching, the rider can switch to a higher category for a faster pickup, at a price that holds for a short time. It starts at the minute of the upgrade waiting step. When the rider opens Cancel, the offer shows at any time.";
  assert.match((sv as Record<string, string>)[key] ?? "", /När kunden öppnar Avboka/);
  assert.match((fr as Record<string, string>)[key] ?? "", /Quand le client ouvre Annuler/);
  assert.ok((en as Record<string, string>)[key]);
});

test("v0.18.191 popup (owner mockup v3 'Yes, build'): Popup shows for (s) default 25 and Popup sound default on, read and written per zone", async () => {
  const { upgradePopupDefault, upgradePopupOf } = await import("../dispatch/upgradeOffer.ts");
  assert.deepEqual(upgradePopupDefault(), { seconds: 25, sound: true });
  assert.deepEqual(upgradePopupOf({ seconds: 40, sound: false }), { seconds: 40, sound: false });
  assert.deepEqual(upgradePopupOf({ seconds: 500, sound: "x" }), { seconds: 25, sound: true });
  const zone = rulesOfDispatch({ upgradePopup: { seconds: 30, sound: false } } as never, null, zoneDefault("Z001"));
  assert.deepEqual((zone as { upgradePopup?: unknown }).upgradePopup, { seconds: 30, sound: false });
  const doc = dispatchDocumentOf(zone, "Z001", null) as { upgradePopup: { seconds: number; sound: boolean } };
  assert.deepEqual(doc.upgradePopup, { seconds: 30, sound: false });
  assert.match(CARD, /info="dispatch\.upgrade\.popupSeconds"/);
  assert.match(CARD, /info="dispatch\.upgrade\.popupSound"/);
  for (const k of ["Popup shows for (s)", "Popup sound"] as const) {
    assert.ok((sv as Record<string, string>)[k] && (sv as Record<string, string>)[k] !== k, "sv " + k);
    assert.ok((fr as Record<string, string>)[k] && (fr as Record<string, string>)[k] !== k, "fr " + k);
  }
});
