import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dispatchDocumentOf, rulesOfDispatch, type Doc } from "./configDocs.ts";
import { zoneDefault } from "../dispatch/rules.ts";
import { changeLines } from "../dispatch/rules/changes.ts";
import { OWN_TURNS_HELP, OWN_TURNS_TITLE, ownTurnsOf, ownTurnsFromDoc } from "../dispatch/rules/ownTurns.ts";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";

/**
 * The turns (contract working name NEXT, contract.json#ownTurns.adminSwitch): Dispatch › the zone › Rides, the card
 * "Directions for the driver" directly under Live traffic. One switch per zone, on when the document has no ownTurns;
 * saving Off writes { on: false }. Fails on main (the card and its rule are new).
 */
test("the switch starts on: a zone without ownTurns reads on, and nothing is published", () => {
  assert.equal(ownTurnsOf(zoneDefault("Z001")), true);
  assert.equal((dispatchDocumentOf(zoneDefault("Z001"), "Z001", null) as Doc)["ownTurns"], undefined);
  assert.equal(rulesOfDispatch({}, null, zoneDefault("Z001")).ownTurns, undefined);
});

test("saving Off writes { on: false }; read back; On after Off writes { on: true }", () => {
  const off = { ...zoneDefault("Z001"), ownTurns: { on: false } };
  const doc = dispatchDocumentOf(off, "Z001", null) as Doc;
  assert.deepEqual(doc["ownTurns"], { on: false });
  assert.equal(ownTurnsOf(off), false);
  assert.deepEqual(rulesOfDispatch(doc, null, zoneDefault("Z001")).ownTurns, { on: false });
  const on = { ...zoneDefault("Z001"), ownTurns: { on: true } };
  assert.deepEqual((dispatchDocumentOf(on, "Z001", null) as Doc)["ownTurns"], { on: true });
  assert.ok(changeLines(zoneDefault("Z001"), off).some((line) => line.includes(OWN_TURNS_TITLE)));
});

test("a wrong value in the document is not set (reads on), as the server reads it", () => {
  assert.equal(ownTurnsFromDoc({ ownTurns: { on: "x" } }), undefined);
  assert.equal(ownTurnsFromDoc({ ownTurns: true }), undefined);
  assert.equal(ownTurnsFromDoc(null), undefined);
  assert.equal(ownTurnsOf({ ownTurns: undefined }), true);
});

test("the card: the approved words, directly under Live traffic, before Live pickup time; no info button", () => {
  assert.equal(OWN_TURNS_TITLE, "Directions for the driver");
  assert.equal(OWN_TURNS_HELP, "Turn right, turn left, roundabouts, in the driver app. Off: only the line on the map, no turns. The price does not change.");
  const page = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
  const traffic = page.indexOf('tr("Live traffic (Google)")');
  const card = page.indexOf("<OwnTurnsCard ");
  const eta = page.indexOf("<LivePickupEtaCard ");
  assert.ok(traffic >= 0 && card > traffic && eta > card, "order: Live traffic, Directions for the driver, Live pickup time");
  const src = readFileSync(new URL("../dispatch/OwnTurnsCard.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\binfo=/);
  assert.match(src, /ownTurns: \{ on: next \}/);
});

test("texts in sv, en and fr", () => {
  for (const key of [OWN_TURNS_TITLE, OWN_TURNS_HELP]) {
    assert.equal((en as Record<string, string>)[key], key, key);
    assert.ok((sv as Record<string, string>)[key] && (sv as Record<string, string>)[key] !== key, "sv " + key);
    assert.ok((fr as Record<string, string>)[key] && (fr as Record<string, string>)[key] !== key, "fr " + key);
  }
});
