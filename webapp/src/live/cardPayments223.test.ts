import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appConfigState, driverAppConfig, riderAppConfig } from "../config/appConfigs.ts";
import { OWNED, dispatchDocumentOf, dispatchOwnedFor, patchChanged, rulesOfDispatch, type Doc } from "./configDocs.ts";
import { zoneDefault } from "../dispatch/rules.ts";
import { changeLines } from "../dispatch/rules/changes.ts";
import { cardPaymentsDefault, cardPaymentsOf, clampHoldPercent, holdAmountMinor, isCashOnlyCountry } from "../dispatch/cardPayments.ts";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * v0.18.223 (contract.json#cardPayments; owner 2026-12-14 card + Apple Pay in the launch, hold % per zone default 20
 * editable): Dispatch › Rides & stops "Card & Apple Pay", default OFF, published as the rider and driver documents'
 * cardPayments; Tunisia cash only. Fails before 0.18.223 (no module, no card, no contract section).
 */
const CARD_UI = readFileSync(new URL("../dispatch/CardPaymentsCard.tsx", import.meta.url), "utf8");
const ZONE_TAB = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
const NOW = "2026-12-14T08:00:00Z";
const CP = (contract as unknown as { cardPayments: { defaults: { on: boolean; holdPercent: number }; cashOnlyCountries: string[] } }).cardPayments;
const fixture = JSON.parse(readFileSync(new URL("../../../contracts/fixtures/card_payments.json", import.meta.url), "utf8")) as { holds: { price: number; holdPercent: number; hold: number }[] };

test("defaults are the owner's: OFF, hold 20 % (from the contract 0.18.223)", () => {
  assert.equal(CP.defaults.on, false);
  assert.equal(CP.defaults.holdPercent, 20);
  assert.deepEqual(cardPaymentsDefault(), { on: false, holdPercent: 20 });
  assert.deepEqual(zoneDefault("Z001").cardPayments, { on: false, holdPercent: 20 });
});

test("read: missing or bad values = defaults; Tunisia is cash only", () => {
  assert.deepEqual(cardPaymentsOf(undefined), { on: false, holdPercent: 20 });
  assert.deepEqual(cardPaymentsOf({ on: true, holdPercent: 35 }), { on: true, holdPercent: 35 });
  assert.deepEqual(cardPaymentsOf({ on: "yes", holdPercent: 101 }), { on: false, holdPercent: 20 });
  assert.equal(cardPaymentsOf({ holdPercent: 12.5 }).holdPercent, 20);
  assert.ok(isCashOnlyCountry("TN") && !isCashOnlyCountry("SE") && !isCashOnlyCountry("FR"));
  assert.equal(cardPaymentsOf({ on: true }, "TN").on, false);
  assert.equal(clampHoldPercent(250), 100);
  assert.equal(clampHoldPercent(-3), 0);
  assert.equal(clampHoldPercent(19.6), 20);
});

test("hold amount = the contract's reference cases", () => {
  for (const h of fixture.holds) assert.equal(holdAmountMinor(h.price, h.holdPercent), h.hold, JSON.stringify(h));
});

test("publish: rider and driver documents carry cardPayments; read back; change lines name it", () => {
  assert.ok(OWNED.dispatch.rider.includes("cardPayments"));
  assert.ok(OWNED.dispatch.driver.includes("cardPayments"));
  assert.ok(!dispatchOwnedFor(false).rider.includes("cardPayments"), "not written when the rider document could not be read");
  const zone = zoneDefault("Z001");
  const changed = { ...zone, cardPayments: { on: true, holdPercent: 30 } };
  const before = riderAppConfig("Z001", appConfigState({ now: NOW })) as unknown as Doc;
  const after = riderAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: changed } } } as never)) as unknown as Doc;
  assert.deepEqual(before["cardPayments"], { on: false, holdPercent: 20 });
  const sent = patchChanged({ zoneId: "Z001" }, before, after, OWNED.dispatch.rider);
  assert.deepEqual(sent["cardPayments"], { on: true, holdPercent: 30 });
  const driver = driverAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: changed } } } as never)) as unknown as Doc;
  assert.deepEqual(driver["cardPayments"], { on: true, holdPercent: 30 });
  const doc = dispatchDocumentOf(zone, "Z001", null);
  assert.deepEqual(rulesOfDispatch(doc, null, zone, { cardPayments: { on: true, holdPercent: 25 } }).cardPayments, { on: true, holdPercent: 25 });
  const lines = changeLines(zone, changed);
  assert.ok(lines.some((l) => l.startsWith("Riders can pay by card and Apple Pay")), lines.join(" | "));
  assert.ok(lines.some((l) => l.startsWith("Hold extra %")), lines.join(" | "));
});

test("the card is on Rides & stops, locked for a cash-only country, translated", () => {
  assert.ok(ZONE_TAB.includes("<CardPaymentsCard zone={zone}"));
  assert.ok(CARD_UI.includes("isCashOnlyCountry(country)") && CARD_UI.includes("disabled || locked"));
  for (const key of ["Card & Apple Pay", "Riders can pay by card and Apple Pay", "Hold extra %", "This country is cash only: card and Apple Pay stay off."]) {
    assert.ok(CARD_UI.includes(`tr("${key}"`), key);
    assert.ok(key in en && key in sv && key in fr, `${key} translated`);
  }
  assert.equal((sv as Record<string, string>)["Card & Apple Pay"], "Kort och Apple Pay");
});
