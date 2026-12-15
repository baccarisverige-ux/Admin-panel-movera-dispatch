import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyPreset, copyParts, presetFrom, zoneDefault } from "./rules.ts";
import { CARD_ON_QUESTION, confirmCardChanges, turnsCardOn } from "./cardPayments.ts";

/**
 * Fable 2 C (contract.json#cardPayments.zoneSwitch; the confirm of d0840d6): "Copy to other zones" and the Dispatch
 * presets turned card payments ON in a zone without the question the Card & Apple Pay switch asks. Now they ask the
 * same question first (once per copy), and a No changes nothing. Turning card OFF, or copying with card already on /
 * off on both sides, asks nothing.
 */
const RULES_VIEW = readFileSync(new URL("./RulesView.tsx", import.meta.url), "utf8");
const on = { ...zoneDefault("Z001"), cardPayments: { on: true, holdPercent: 20 } };
const off = zoneDefault("Z002");

function spy(answer: boolean) {
  const asked: string[] = [];
  return { asked, ask: (text: string) => { asked.push(text); return answer; } };
}

test("C: Copy to other zones (Rides & stops) that turns card ON asks the switch's question; No = not copied", () => {
  const copied = copyParts(on, off, ["rides"]);
  assert.equal(copied.cardPayments?.on, true, "the Rides & stops part carries the card switch");
  const no = spy(false);
  assert.equal(confirmCardChanges([{ before: off.cardPayments, after: copied.cardPayments }, { before: off.cardPayments, after: copied.cardPayments }], "SE", CARD_ON_QUESTION, no.ask), false);
  assert.deepEqual(no.asked, [CARD_ON_QUESTION], "one question for the whole copy, the switch's own text");
  const yes = spy(true);
  assert.equal(confirmCardChanges([{ before: off.cardPayments, after: copied.cardPayments }], "SE", CARD_ON_QUESTION, yes.ask), true);
  assert.equal(yes.asked.length, 1);
});

test("C: a copy or preset that does not turn card ON asks nothing (OFF, already on, other parts, cash-only country)", () => {
  const silent = spy(false);
  assert.equal(confirmCardChanges([{ before: on.cardPayments, after: off.cardPayments }], "SE", CARD_ON_QUESTION, silent.ask), true, "turning OFF");
  assert.equal(confirmCardChanges([{ before: on.cardPayments, after: on.cardPayments }], "SE", CARD_ON_QUESTION, silent.ask), true, "already on");
  assert.equal(confirmCardChanges([{ before: off.cardPayments, after: copyParts(on, off, ["radar"]).cardPayments }], "SE", CARD_ON_QUESTION, silent.ask), true, "another part");
  assert.equal(turnsCardOn(off.cardPayments, on.cardPayments, "TN"), false, "Tunisia is cash only: card never turns on");
  assert.deepEqual(silent.asked, []);
});

test("C: a saved preset with card ON asks before it is used on a zone where card is off", () => {
  const preset = presetFrom(on, "Card zone", "P-1");
  const next = applyPreset(off, preset, "SE");
  assert.equal(next.cardPayments?.on, true);
  const no = spy(false);
  assert.equal(confirmCardChanges([{ before: off.cardPayments, after: next.cardPayments }], "SE", CARD_ON_QUESTION, no.ask), false);
  assert.deepEqual(no.asked, [CARD_ON_QUESTION]);
});

test("C: RulesView asks before Copy to other zones and before Use of a preset", () => {
  const copy = RULES_VIEW.slice(RULES_VIEW.indexOf("<CopyDialog open"), RULES_VIEW.indexOf("<PresetDialog open"));
  const preset = RULES_VIEW.slice(RULES_VIEW.indexOf("<PresetDialog open"), RULES_VIEW.indexOf("function CopyDialog"));
  for (const [name, part] of [["copy", copy], ["preset", preset]] as const) {
    const asks = part.indexOf("confirmCardChanges(");
    assert.ok(asks > 0, `${name}: asks the card question`);
    assert.ok(asks < part.indexOf("onRules("), `${name}: asks before anything changes`);
    assert.match(part, /tr\(CARD_ON_QUESTION\)/, `${name}: the switch's own (translated) question`);
  }
});
