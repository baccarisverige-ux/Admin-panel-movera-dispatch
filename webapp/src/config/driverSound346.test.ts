import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { COUNTRY_RULES_PANEL_KEYS, countryRulesOf, type CountryRulesInput } from "../live/configDocs.ts";
import { TIPS_INFO } from "../ui/settingInfo/tips.ts";
import { PRICING_FIELDS, completeCountrySettings, countrySettingsIssues, countrySettingsLines, defaultCountrySettings } from "./countrySettings.ts";
import { DRIVER_SOUND_BATTERY, DRIVER_SOUND_DEFAULTS, DRIVER_SOUND_SWITCHES, OFFER_SOUNDS, offerSoundName, driverSoundIssues, driverSoundLines, driverSoundOf, driverSoundPart } from "./driverSound.ts";

/**
 * Contract v0.18.346 (contract.json#driverSound; SOUND-VOICE-ACCESSIBILITY, owner 2026-12-30, answers Q1-Q9): Pricing ›
 * Tips & limits › Driver sounds — the start values of the driver app's Sound & voice and Accessibility switches, per
 * country (CountryRules.driverSound), saved with Save tips & limits and published with country_rules like Chat.
 */
const contract = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as {
  configDefaults: { driverSound: unknown };
  driverSound: { settings: { voiceIds?: string[]; offerSoundIds: string[]; fields: Record<string, string>; ranges: Record<string, [number, number]> }; offerSounds: { ids: string[]; names: Record<string, string> } };
};

test("v0.18.346: the start values, the 11 offer sounds and the volume range are the contract copy's", () => {
  assert.deepEqual(DRIVER_SOUND_DEFAULTS, contract.configDefaults.driverSound);
  // One man voice, on/off only (owner 19:05 UTC 30 Dec): no list of voices any more.
  assert.equal(contract.driverSound.settings.voiceIds, undefined);
  // The 11 offer sounds (owner ~19:20 UTC 30 Dec), the same names in every language (~19:30 UTC).
  assert.deepEqual([...OFFER_SOUNDS], contract.driverSound.settings.offerSoundIds);
  assert.deepEqual([...OFFER_SOUNDS], contract.driverSound.offerSounds.ids);
  for (const id of OFFER_SOUNDS) assert.equal(offerSoundName(id), contract.driverSound.offerSounds.names[id], id);
  assert.deepEqual(contract.driverSound.settings.ranges.volume, [0, 1]);
  // Every contract field is on the card: the voice, the volume, the 3 battery levels and the 8 switches.
  assert.deepEqual(new Set(["volume", "offerSoundStart", ...DRIVER_SOUND_BATTERY.map((b) => b.key), ...DRIVER_SOUND_SWITCHES.map((s) => s.key)]), new Set(Object.keys(contract.driverSound.settings.fields)));
  for (const { key, min, max } of DRIVER_SOUND_BATTERY) assert.deepEqual(contract.driverSound.settings.ranges[key], [min, max], key);
  assert.deepEqual(DRIVER_SOUND_DEFAULTS, { tripVoice: true, offerSoundStart: "movera", tripEvents: true, deviceIssues: true, batteryWarnFirst: 25, batteryWarnSecond: 15, batteryWarnCritical: 5, navigationVoice: false, navigationLower: false, alwaysPlayRequests: true, flash: false, torch: true, vibrate: true, volume: 0.7 });
});

test("v0.18.346: a stored block reads field by field; missing or wrong values are the start values (as the server serves)", () => {
  assert.deepEqual(driverSoundOf(undefined), DRIVER_SOUND_DEFAULTS);
  assert.deepEqual(driverSoundOf("loud"), DRIVER_SOUND_DEFAULTS);
  assert.deepEqual(driverSoundOf({ tripVoice: false, volume: 0.4, flash: true }), { ...DRIVER_SOUND_DEFAULTS, tripVoice: false, volume: 0.4, flash: true });
  assert.deepEqual(driverSoundOf({ voiceId: "robot", tripVoice: "on", volume: 2, flash: "yes", vibrate: false }), { ...DRIVER_SOUND_DEFAULTS, vibrate: false });
  // Battery levels (owner Q5+): one out of range is its start value; three out of order are the three start values.
  assert.deepEqual(driverSoundOf({ batteryWarnFirst: 30, batteryWarnSecond: 20, batteryWarnCritical: 10 }), { ...DRIVER_SOUND_DEFAULTS, batteryWarnFirst: 30, batteryWarnSecond: 20, batteryWarnCritical: 10 });
  assert.deepEqual(driverSoundOf({ batteryWarnFirst: 40, batteryWarnCritical: 2.5 }), { ...DRIVER_SOUND_DEFAULTS, batteryWarnFirst: 40 });
  assert.deepEqual(driverSoundOf({ batteryWarnFirst: 10, batteryWarnSecond: 20 }), DRIVER_SOUND_DEFAULTS);
  assert.deepEqual(defaultCountrySettings("SE").driverSound, DRIVER_SOUND_DEFAULTS);
  assert.ok((PRICING_FIELDS as readonly string[]).includes("driverSound"));
  assert.deepEqual(completeCountrySettings("SE", { driverSound: { tripVoice: false } }).driverSound, { ...DRIVER_SOUND_DEFAULTS, tripVoice: false });
});

test("v0.18.346: a wrong voice or volume stops the save; each change is one line in the save dialog", () => {
  assert.deepEqual(driverSoundIssues("Sweden", DRIVER_SOUND_DEFAULTS), []);
  assert.deepEqual(driverSoundIssues("Sweden", { ...DRIVER_SOUND_DEFAULTS, offerSoundStart: "chord" as never }), ["Sweden: choose one of the 11 offer sounds."]);
  assert.deepEqual(driverSoundOf({ offerSoundStart: "glide" }), { ...DRIVER_SOUND_DEFAULTS, offerSoundStart: "glide" });
  assert.deepEqual(driverSoundOf({ offerSoundStart: "tap" }), DRIVER_SOUND_DEFAULTS);
  assert.deepEqual(driverSoundLines(DRIVER_SOUND_DEFAULTS, { ...DRIVER_SOUND_DEFAULTS, offerSoundStart: "sonar" }), ["Start offer sound (driver): Movera → Sonar"]);
  for (const volume of [-0.1, 1.01, Number.NaN]) assert.equal(driverSoundIssues("Sweden", { ...DRIVER_SOUND_DEFAULTS, volume }).length, 1, String(volume));
  for (const bad of [{ batteryWarnFirst: 51 }, { batteryWarnSecond: 4 }, { batteryWarnCritical: 0 }, { batteryWarnCritical: 21 }, { batteryWarnSecond: 12.5 }]) {
    assert.deepEqual(driverSoundIssues("Sweden", { ...DRIVER_SOUND_DEFAULTS, ...bad }).length, 1, JSON.stringify(bad));
  }
  assert.deepEqual(driverSoundIssues("Sweden", { ...DRIVER_SOUND_DEFAULTS, batteryWarnSecond: 30 }), ["Sweden: the battery warnings must go down: red below the second, the second below the first."]);
  assert.deepEqual(driverSoundIssues("Sweden", { ...DRIVER_SOUND_DEFAULTS, batteryWarnFirst: 50, batteryWarnSecond: 5, batteryWarnCritical: 1 }), []);
  assert.deepEqual(driverSoundIssues("Sweden", { ...DRIVER_SOUND_DEFAULTS, batteryWarnFirst: 60 }), ["Sweden: First low battery warning must be a whole number from 5 % to 50 %."]);
  const base = defaultCountrySettings("SE");
  assert.ok(countrySettingsIssues("SE", { ...base, driverSound: { ...base.driverSound, volume: 2 } }).some((line) => line.includes("driver sound volume")));
  assert.deepEqual(driverSoundLines(DRIVER_SOUND_DEFAULTS, DRIVER_SOUND_DEFAULTS), []);
  assert.deepEqual(driverSoundLines(DRIVER_SOUND_DEFAULTS, { ...DRIVER_SOUND_DEFAULTS, tripVoice: false, volume: 0.5, flash: true }), [
    "Driver sound volume (start value): 70 % → 50 %",
    "Trip voice (driver, start value): On → Off",
    "Screen flash for requests (driver, start value): Off → On",
  ]);
  assert.deepEqual(driverSoundLines(DRIVER_SOUND_DEFAULTS, { ...DRIVER_SOUND_DEFAULTS, batteryWarnCritical: 3 }), ["Red battery warning (driver, start value): 5 % → 3 %"]);
  assert.ok(countrySettingsLines("SE", base, { ...base, driverSound: { ...base.driverSound, navigationVoice: true } }).includes("Voice navigation (driver, start value): Off → On"));
});

const input = (extra: Partial<CountryRulesInput> = {}): CountryRulesInput => ({ tips: [10, 20], raiseSteps: [10], driverBonus: { defaultLimit: 100, hardMax: 500 }, ...extra });

test("v0.18.346: the country_rules document — written when not the start values or already stored, per country or zone, kept when left out", () => {
  assert.ok((COUNTRY_RULES_PANEL_KEYS as readonly string[]).includes("driverSound"));
  // The start values on a document that never had it: not written (a server before v0.18.346 gets the same document).
  assert.equal("driverSound" in countryRulesOf("SE", "SEK", input({ driverSound: { ...DRIVER_SOUND_DEFAULTS } }), null), false);
  const changed = { ...DRIVER_SOUND_DEFAULTS, tripVoice: false, volume: 0.9 };
  assert.deepEqual(countryRulesOf("SE", "SEK", input({ driverSound: changed }), null)["driverSound"], changed);
  // A zone's own rules may carry it too (like chat).
  assert.deepEqual(countryRulesOf("SE", "SEK", input({ driverSound: changed }), null, { standard: false })["driverSound"], changed);
  // Back to the start values on a document that has it: written as the start values.
  assert.deepEqual(countryRulesOf("SE", "SEK", input({ driverSound: { ...DRIVER_SOUND_DEFAULTS } }), { driverSound: changed })["driverSound"], DRIVER_SOUND_DEFAULTS);
  // A save that does not carry it keeps the stored block.
  assert.deepEqual(countryRulesOf("SE", "SEK", input(), { driverSound: { flash: true } })["driverSound"], { flash: true });
  assert.deepEqual([driverSoundPart(undefined, undefined), driverSoundPart(DRIVER_SOUND_DEFAULTS, undefined)], [{}, {}]);
  // Every key the server allows, and no other (the server refuses an unknown key).
  assert.deepEqual(Object.keys(driverSoundPart(changed, undefined).driverSound!).sort(), Object.keys(contract.driverSound.settings.fields).sort());
});

test("v0.18.346: the card (next to Chat) has the trip voice switch, the start offer sound, the volume in % and the 9 switches, each with its i; torch locked while flash is off", () => {
  const card = readFileSync(new URL("../pricing/DriverSoundCard.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../pricing/CountryExtrasPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /<ChatSettingsCard [^\n]*\n[^\n]*\n\s*<DriverSoundCard shown=\{shown\.driverSound\} saved=\{saved\.driverSound\} canEdit=\{canEdit\} onChange=\{\(driverSound\) => edit\(\{ driverSound \}\)\} \/>/);
  assert.doesNotMatch(card, /voiceId/);
  // One select only: the start offer sound, its 11 names untranslated, with its i.
  assert.equal(card.match(/<select/g)?.length, 1);
  assert.match(card, /data-testid="driver-sound-offer-sound" value=\{shown\.offerSoundStart\}[^\n]*set\(\{ offerSoundStart: event\.target\.value as OfferSoundId \}\)/);
  assert.match(card, /OFFER_SOUNDS\.map\(\(id\) => <option key=\{id\} value=\{id\}>\{offerSoundName\(id\)\}<\/option>\)/);
  assert.match(card, /<SettingInfo id="tips\.driverSound\.offerSoundStart"/);
  assert.match(card, /<Toggle info="tips\.driverSound\.tripVoice" label=\{tr\("Trip voice \(start value\)"\)\} testId="driver-sound-trip-voice"/);
  assert.match(card, /value=\{Math\.round\(shown\.volume \* 100\)\} unit="%" step=\{5\} min=\{0\} max=\{100\}/);
  assert.match(card, /set\(\{ volume: Math\.min\(100, Math\.max\(0, Math\.round\(value\)\)\) \/ 100 \}\)/);
  for (const { key } of DRIVER_SOUND_SWITCHES) assert.match(card, new RegExp(`<Toggle info="tips\\.driverSound\\.${key}" [^\\n]*on=\\{shown\\.${key}\\}[^\\n]*set\\(\\{ ${key} \\}\\)`), key);
  assert.match(card, /testId="driver-sound-torch" on=\{shown\.torch\} disabled=\{off \|\| !shown\.flash\}/);
  assert.match(card, /info="tips\.driverSound\.volume"/);
  // The 3 battery levels sit right under "Announce device issues", in %, whole numbers, marked when out of order.
  assert.match(card, /testId="driver-sound-device-issues"[^\n]*\n\s*<label className="field"><span>\{tr\(FIRST\.label\)\}<\/span><NumberField info="tips\.driverSound\.batteryWarnFirst" \{\.\.\.level\(FIRST\)\} \/>/);
  assert.match(card, /<NumberField info="tips\.driverSound\.batteryWarnSecond" \{\.\.\.level\(SECOND\)\} \/>/);
  assert.match(card, /<NumberField info="tips\.driverSound\.batteryWarnCritical" \{\.\.\.level\(CRITICAL\)\} \/>/);
  assert.match(card, /value: shown\[key\], unit: "%", step: 1, min, max,[^\n]*invalid: !batteryInOrder\(shown\)/);
});

test("v0.18.346: every word is in sv and fr, and each setting has its English 'i' text with the start value", () => {
  const keys = ["{0} Driver sounds", "Trip voice (start value)", "Volume of Movera sounds", ...DRIVER_SOUND_BATTERY.map((b) => b.label), ...DRIVER_SOUND_SWITCHES.map((s) => s.label)];
  for (const key of keys) {
    assert.equal(en[key as keyof typeof en], key);
    assert.ok(sv[key as keyof typeof sv] && sv[key as keyof typeof sv] !== key, `sv: ${key}`);
    assert.ok(fr[key as keyof typeof fr] && fr[key as keyof typeof fr] !== key, `fr: ${key}`);
  }
  assert.equal(sv["Trip voice (start value)" as keyof typeof sv], "Resröst (startvärde)");
  assert.equal(fr["Trip voice (start value)" as keyof typeof fr], "Voix de course (valeur de départ)");
  for (const gone of ["Clear voice", "Driver voice"]) assert.equal(en[gone as keyof typeof en], undefined, gone);
  assert.equal(TIPS_INFO["tips.driverSound.voiceId"], undefined);
  assert.match(TIPS_INFO["tips.driverSound.tripVoice"]!.what, /one man trip voice/);
  assert.equal(TIPS_INFO["tips.driverSound.offerSoundStart"]?.default, "Movera.");
  for (const key of ["Start offer sound", "{0}: choose one of the 11 offer sounds.", "Start offer sound (driver): {0} → {1}", "Offer sound: {0}", "Offer sound: the country's start sound"]) {
    assert.equal(en[key as keyof typeof en], key);
    assert.ok(sv[key as keyof typeof sv] && sv[key as keyof typeof sv] !== key, `sv: ${key}`);
    assert.ok(fr[key as keyof typeof fr] && fr[key as keyof typeof fr] !== key, `fr: ${key}`);
  }
  assert.match(TIPS_INFO["tips.driverSound.volume"]!.default, /70 %/);
  for (const { key } of DRIVER_SOUND_SWITCHES) {
    const info = TIPS_INFO[`tips.driverSound.${key}`];
    assert.ok(info, key);
    assert.equal(info.default, DRIVER_SOUND_DEFAULTS[key] ? "On." : "Off.", key);
  }
  for (const { key } of DRIVER_SOUND_BATTERY) assert.equal(TIPS_INFO[`tips.driverSound.${key}`]?.default, `${DRIVER_SOUND_DEFAULTS[key]} %.`, key);
  // Owner Q8 final ("White blink + torch").
  assert.match(TIPS_INFO["tips.driverSound.flash"]!.what, /the screen blinks white 3 times and the phone light flashes/);
});

test("v0.18.346: the driver's own offer sound is shown read only in Ride preferences (AdminDriverPreferences.offerSoundId)", () => {
  const view = readFileSync(new URL("../live/LiveProfileData.tsx", import.meta.url), "utf8");
  assert.match(view, /const sound = q\.data\?\.offerSoundId;/);
  assert.match(view, /data-testid="driver-offer-sound">\{isOfferSoundId\(sound\) \? tr\("Offer sound: \{0\}", \[offerSoundName\(sound\)\]\) : tr\("Offer sound: the country's start sound"\)\}/);
  assert.doesNotMatch(view, /offerSoundId[^\n]*(PUT|put\(|onChange)/);
});
