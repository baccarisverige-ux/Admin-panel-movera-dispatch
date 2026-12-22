import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appConfigState, riderAppConfig } from "../config/appConfigs.ts";
import { OWNED, dispatchDocumentOf, dispatchOwnedFor, patchChanged, rulesOfDispatch, type Doc } from "./configDocs.ts";
import { zoneDefault } from "../dispatch/rules.ts";
import { changeLines } from "../dispatch/rules/changes.ts";
import { COMPRESS_STEPS, IMAGE_MAX_CHARS, imageFromLink, moveCard, searchingSheetDefault, searchingSheetOf, validImage } from "../dispatch/searchingSheet.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * v0.18.192 (contract.json#searchingSheet; owner 2026-11-30 "Ok so now build"): Dispatch › Safety "Searching sheet
 * cards": per zone each card on/off, texts sv/fr/en, order, image (upload or link), auto-advance seconds, game on/off and
 * the popup image, published as the rider document's searchingSheet. Fails before 0.18.192 (no module, no card).
 */
const ZONE_UI = readFileSync(new URL("../dispatch/SearchingSheetCard.tsx", import.meta.url), "utf8");
const ZONE_TAB = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
const NOW = "2026-11-30T08:00:00Z";

test("defaults are the owner's: 10 s one round, game on, safety first", () => {
  const d = searchingSheetDefault();
  assert.equal(d.autoAdvanceSeconds, 10);
  assert.equal(d.gameOn, true);
  assert.deepEqual(d.cards.map((c) => c.id), ["safety", "payment", "places", "game"]);
  assert.deepEqual(zoneDefault("Z001").searchingSheet, d);
});

test("read: stored order kept, missing cards added, bad values = defaults; move and links", () => {
  const s = searchingSheetOf({ autoAdvanceSeconds: 1, cards: [{ id: "game", on: false }, { id: "zzz" }] });
  assert.equal(s.autoAdvanceSeconds, 10);
  assert.deepEqual(s.cards.map((c) => c.id), ["game", "safety", "payment", "places"]);
  assert.deepEqual(moveCard(s, 0, 1).cards.map((c) => c.id), ["safety", "game", "payment", "places"]);
  assert.equal(imageFromLink(" https://cdn.test/a.jpg "), "https://cdn.test/a.jpg");
  assert.equal(imageFromLink("http://cdn.test/a.jpg"), null);
  assert.equal(validImage("data:image/png;base64,AAAA"), true);
  assert.equal(validImage("data:text/html;base64,AAAA"), false);
  // Five pictures must fit in the server's 1 MB JSON body: at most 150,000 characters each.
  assert.equal(IMAGE_MAX_CHARS, 150_000);
  assert.equal(validImage("data:image/jpeg;base64," + "A".repeat(150_000 - 23)), true);
  assert.equal(validImage("data:image/jpeg;base64," + "A".repeat(150_000 - 22)), false);
  assert.ok(COMPRESS_STEPS[0][0] <= 720 && COMPRESS_STEPS.every(([side], i) => i === 0 || side <= COMPRESS_STEPS[i - 1][0]));
});

test("publish: the rider document carries searchingSheet; read back from it; the change line names it", () => {
  assert.ok(OWNED.dispatch.rider.includes("searchingSheet"));
  assert.ok(!dispatchOwnedFor(false).rider.includes("searchingSheet"), "not written when the rider document could not be read");
  const zone = zoneDefault("Z001");
  const changed = { ...zone, searchingSheet: { ...searchingSheetDefault(), autoAdvanceSeconds: 0, gameOn: false } };
  const before = riderAppConfig("Z001", appConfigState({ now: NOW })) as unknown as Doc;
  const after = riderAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: changed } } } as never)) as unknown as Doc;
  assert.deepEqual(before["searchingSheet"], searchingSheetDefault());
  const sent = patchChanged({ zoneId: "Z001" }, before, after, OWNED.dispatch.rider);
  assert.equal((sent["searchingSheet"] as { gameOn: boolean }).gameOn, false);
  const doc = dispatchDocumentOf(zone, "Z001", null);
  assert.equal(rulesOfDispatch(doc, null, zone, { searchingSheet: { gameOn: false } }).searchingSheet?.gameOn, false);
  const lines = changeLines(zone, changed);
  assert.ok(lines.some((l) => l.startsWith("Searching sheet cards")), lines.join(" | "));
});

test("the card is on the Safety tab with every control, in three languages", () => {
  assert.ok(ZONE_TAB.includes("<SearchingSheetCard zone={zone}"));
  for (const key of ["Searching sheet cards", "Auto-advance (s)", "Movera Race game", "Popup image", "Upload image", "Image link", "Move up", "Move down"]) {
    assert.ok(ZONE_UI.includes(`tr("${key}")`) || ZONE_UI.includes(`"${key}"`), key);
    assert.ok(key in en && key in sv && key in fr, `${key} translated`);
  }
});

// Owner 2026-12-22 (contract.json#searchingSheet.game, v0.18.231): the searching game is Movera Race, a driving game.
test("the searching game is called Movera Race everywhere, never Movera Park or a parking game", () => {
  const info = readFileSync(new URL("../ui/settingInfo/dispatchZone.ts", import.meta.url), "utf8");
  const changes = readFileSync(new URL("../dispatch/rules/changes.ts", import.meta.url), "utf8");
  const dictionaries = [en, sv, fr].map((words) => JSON.stringify(words)).join("\n");
  for (const [name, text] of Object.entries({ ZONE_UI, info, changes, dictionaries })) {
    assert.doesNotMatch(text, /Movera Park\b/, name);
    assert.doesNotMatch(text, /parking game|park the car in the green spot/, name);
  }
  for (const key of ["Movera Race", "Movera Race game", "Searching sheet cards: Movera Race game"]) {
    for (const words of [en, sv, fr]) assert.match((words as Record<string, string>)[key] ?? "", /Movera Race/, key);
  }
  const zone = zoneDefault("Z001");
  const zoneOff = { ...zone, searchingSheet: { ...searchingSheetDefault(), gameOn: false } };
  assert.ok(changeLines(zone, zoneOff).some((line) => line.includes("Movera Race game")));
});
