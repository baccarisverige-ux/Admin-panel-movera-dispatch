import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appConfigState, riderAppConfig } from "../config/appConfigs.ts";
import { OWNED, dispatchDocumentOf, dispatchOwnedFor, patchChanged, rulesOfDispatch, type Doc } from "./configDocs.ts";
import { zoneDefault } from "../dispatch/rules.ts";
import { changeLines } from "../dispatch/rules/changes.ts";
import { BUSY_TEXT_MAX, busyLabelDefault, busyLabelOf } from "../dispatch/busyLabel.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * v0.18.200 (contract.json#busyCategory; owner 2026-12-03 "Busy but still can book", "V1 grey Busy pill"): Dispatch ›
 * Safety "Busy on Choose your ride": per zone a switch (default on) and the busy text sv/fr/en (Upptagen / Occupé /
 * Busy), published as the rider document's busyLabel. Fails before 0.18.200 (no module, no card).
 */
const ZONE_UI = readFileSync(new URL("../dispatch/BusyLabelCard.tsx", import.meta.url), "utf8");
const ZONE_TAB = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
const NOW = "2026-12-03T08:00:00Z";

test("defaults are the owner's: on, Upptagen / Occupé / Busy (from the contract)", () => {
  assert.deepEqual(busyLabelDefault(), { on: true, text: { sv: "Upptagen", fr: "Occupé", en: "Busy" } });
  assert.deepEqual(zoneDefault("Z001").busyLabel, busyLabelDefault());
  assert.equal(BUSY_TEXT_MAX, 24);
});

test("read: missing or bad values = defaults, like the server", () => {
  assert.deepEqual(busyLabelOf(undefined), busyLabelDefault());
  assert.deepEqual(busyLabelOf({ on: false, text: { sv: "Full", en: "", fr: 3 } }), { on: false, text: { sv: "Full", fr: "Occupé", en: "Busy" } });
  assert.equal(busyLabelOf({ on: "no" }).on, true);
  assert.equal(busyLabelOf({ text: { en: "x".repeat(25) } }).text.en, "Busy");
});

test("publish: the rider document carries busyLabel; read back from it; the change line names it", () => {
  assert.ok(OWNED.dispatch.rider.includes("busyLabel"));
  assert.ok(!dispatchOwnedFor(false).rider.includes("busyLabel"), "not written when the rider document could not be read");
  const zone = zoneDefault("Z001");
  const changed = { ...zone, busyLabel: { on: false, text: { sv: "Full", fr: "Occupé", en: "Busy" } } };
  const before = riderAppConfig("Z001", appConfigState({ now: NOW })) as unknown as Doc;
  const after = riderAppConfig("Z001", appConfigState({ now: NOW, dispatch: { live: { Z001: changed } } } as never)) as unknown as Doc;
  assert.deepEqual(before["busyLabel"], busyLabelDefault());
  const sent = patchChanged({ zoneId: "Z001" }, before, after, OWNED.dispatch.rider);
  const sentBusy = sent["busyLabel"] as { on: boolean; text: { sv: string } };
  assert.equal(sentBusy.on, false);
  assert.equal(sentBusy.text.sv, "Full");
  const doc = dispatchDocumentOf(zone, "Z001", null);
  assert.equal(rulesOfDispatch(doc, null, zone, { busyLabel: { on: false } }).busyLabel?.on, false);
  const lines = changeLines(zone, changed);
  assert.ok(lines.some((l) => l.startsWith("Show Busy on Choose your ride")), lines.join(" | "));
  assert.ok(lines.some((l) => l.startsWith("Busy text (Svenska)")), lines.join(" | "));
});

test("the card is on the Safety tab with the switch and three texts, translated", () => {
  assert.ok(ZONE_TAB.includes("<BusyLabelCard zone={zone}"));
  for (const key of ["Busy on Choose your ride", "Show Busy on Choose your ride", "Busy text ({0})", "Off: no pill; the row looks as before."]) {
    assert.ok(ZONE_UI.includes(`tr("${key}"`), key);
    assert.ok(key in en && key in sv && key in fr, `${key} translated`);
  }
  assert.equal((sv as Record<string, string>)["Busy on Choose your ride"], "Upptagen på Välj resa");
});

test("editing: a cleared text stays empty while typing; the default comes back only on blur / save (Fable)", async () => {
  const { busyLabelDraft, busyTextOnBlur } = await import("../dispatch/busyLabel.ts");
  const draft = busyLabelDraft({ on: true, text: { sv: "", fr: "Occupé", en: "Busy" } });
  assert.equal(draft.text.sv, "", "raw input kept while editing");
  assert.equal(busyLabelDraft(undefined).text.sv, "Upptagen");
  assert.equal(busyTextOnBlur("sv", ""), "Upptagen");
  assert.equal(busyTextOnBlur("en", "  "), "Busy");
  assert.equal(busyTextOnBlur("fr", "Complet"), "Complet");
  assert.equal(busyLabelOf(draft).text.sv, "Upptagen", "save normalizes");
  assert.ok(ZONE_UI.includes("busyLabelDraft(") && ZONE_UI.includes("onBlur"), "the card edits the raw draft and fixes on blur");
});
