import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { DISPATCH_ZONE_INFO } from "../ui/settingInfo/dispatchZone.ts";

/**
 * Owner 2026-12-24: "Share my location" is on by itself (the rider is asked once), also with the phone locked, and each
 * can switch it off for a ride. The admin texts said each side turns it on, and only while the ride screen is open.
 */
const page = readFileSync(new URL("../dispatch/ZoneSettings.tsx", import.meta.url), "utf8");
const card = /<Card title=\{tr\("Live location"\)\}[^\n]*? help=\{tr\("([^"]+)"\)\}/.exec(page)?.[1] ?? "";
const info = DISPATCH_ZONE_INFO["dispatch.zone.ridersAndDriversCanShareLiveLocation"]!;

test("Live location: the card and its i say it is on by itself, also with the phone locked, and can be switched off", () => {
  for (const text of [card, info.what]) {
    assert.doesNotMatch(text, /opt in|turn on|screen is open/i);
    assert.match(text, /by itself/);
    assert.match(text, /asked once/);
    assert.match(text, /phone locked/);
    assert.match(text, /switch it off for a ride/);
    assert.match(text, /never saved/);
  }
});

test("Live location: Swedish and French say the same, and the zone switch is still off until the load test passes", () => {
  const words = {
    en: [en, /by itself/, /phone locked/, /until the load test passes/],
    sv: [sv, /av sig själv/, /telefonen är låst/, /tills belastningstestet är godkänt/],
    fr: [fr, /d'elle-même/, /téléphone verrouillé/, /jusqu'à la réussite du test de charge/],
  } as const;
  for (const [lang, [book, ...says]] of Object.entries(words)) {
    const text = (book as Record<string, string>)[card] ?? "";
    for (const say of says) assert.match(text, say, lang);
  }
  assert.match(info.default, /until the load test passes/);
});
