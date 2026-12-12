import assert from "node:assert/strict";
import test from "node:test";
import { liveDrivers, seenText } from "../dashboard/live.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { COUNTRY_RULES_PANEL_KEYS, COUNTRY_RULES_PANEL_KEYS_AHEAD_OF_COPY, countryRulesOf, type CountryRulesInput } from "../live/configDocs.ts";
import { presenceRecord } from "../live/liveAdminApi.ts";
import { setLiveData } from "../live/realData.ts";
import type { LiveDriverRow } from "../live/types.ts";
import { liveMarkers } from "../trips/present.ts";
import { TIPS_INFO } from "../ui/settingInfo/tips.ts";
import { PRICING_FIELDS, STANDARD_ONLY_FIELDS, countrySettingsOf, defaultCountrySettings, countrySettingsIssues, countrySettingsLines } from "./countrySettings.ts";
import { STALE_FIX_DEFAULT, STALE_FIX_RANGE, oldPositionMinutes, oldPositionText, staleFixIssues, staleFixLines, staleFixMinutesOf, staleFixPart } from "./staleFix.ts";

/**
 * Contract v0.18.218 (contract.json#staleFix; owner "A: stay visible", default 20 min): the admin setting
 * CountryRules.staleFixMaxMinutes (country Standard only, 5-60, default 20) on Pricing › Tips & limits, and the live
 * maps' "Old position · measured X min ago" from LiveDriver.oldPosition / positionAgeSeconds.
 */

test("v0.18.218: the default and range are the contract's; a stored value outside them reads as 20", () => {
  assert.deepEqual([STALE_FIX_DEFAULT, STALE_FIX_RANGE.min, STALE_FIX_RANGE.max], [20, 5, 60]);
  assert.deepEqual([undefined, null, 4, 61, 12.5, "30", 5, 45, 60].map(staleFixMinutesOf), [20, 20, 20, 20, 20, 20, 5, 45, 60]);
  assert.equal(defaultCountrySettings("SE").staleFixMaxMinutes, 20);
  assert.ok((PRICING_FIELDS as readonly string[]).includes("staleFixMaxMinutes"));
  assert.ok((STANDARD_ONLY_FIELDS as readonly string[]).includes("staleFixMaxMinutes"), "one value per country: a zone shows the Standard's, locked");
});

test("v0.18.218: a value outside 5-60 stops the save; a change is one line in the save dialog", () => {
  assert.deepEqual(staleFixIssues("Sweden", 20), []);
  for (const bad of [4, 61, 12.5, Number.NaN]) assert.equal(staleFixIssues("Sweden", bad).length, 1, String(bad));
  assert.match(staleFixIssues("Sweden", 61)[0]!, /5 to 60/);
  assert.deepEqual(staleFixLines(20, 20), []);
  assert.deepEqual(staleFixLines(20, 45), ["Old position of a parked car counts for: 20 min → 45 min"]);
  const base = defaultCountrySettings("SE");
  assert.ok(countrySettingsIssues("SE", { ...base, staleFixMaxMinutes: 61 }).some((line) => line.includes("Old position of a parked car")));
  assert.ok(!countrySettingsIssues("SE", base).some((line) => line.includes("Old position of a parked car")));
  assert.ok(countrySettingsLines("SE", base, { ...base, staleFixMaxMinutes: 10 }).includes("Old position of a parked car counts for: 20 min → 10 min"));
});

const input = (extra: Partial<CountryRulesInput> = {}): CountryRulesInput => ({ tips: [10, 20], raiseSteps: [10], driverBonus: { defaultLimit: 100, hardMax: 500 }, ...extra });

test("v0.18.218: the country_rules document — written on the Standard only, kept when another save leaves it out", () => {
  // The panel owns the key: with the contract copy at v0.18.220 it is in COUNTRY_RULES_PANEL_KEYS, no longer ahead of the copy.
  assert.deepEqual([...COUNTRY_RULES_PANEL_KEYS_AHEAD_OF_COPY], []);
  assert.ok((COUNTRY_RULES_PANEL_KEYS as readonly string[]).includes("staleFixMaxMinutes"));
  // The default on a document that never had it: not written (a server before v0.18.218 gets the same document as before).
  assert.equal("staleFixMaxMinutes" in countryRulesOf("SE", "SEK", input({ staleFixMaxMinutes: 20 }), null), false);
  assert.equal(countryRulesOf("SE", "SEK", input({ staleFixMaxMinutes: 45 }), null)["staleFixMaxMinutes"], 45);
  // Back to the default on a document that has it: written as 20.
  assert.equal(countryRulesOf("SE", "SEK", input({ staleFixMaxMinutes: 20 }), { staleFixMaxMinutes: 45 })["staleFixMaxMinutes"], 20);
  // A save that does not carry it (another caller) keeps the stored value.
  assert.equal(countryRulesOf("SE", "SEK", input(), { staleFixMaxMinutes: 45 })["staleFixMaxMinutes"], 45);
  // A zone's own rules never carry it (the server reads the Standard's).
  assert.equal("staleFixMaxMinutes" in countryRulesOf("SE", "SEK", input({ staleFixMaxMinutes: 45 }), { staleFixMaxMinutes: 20 }, { standard: false }), false);
  assert.deepEqual([staleFixPart(20, undefined), staleFixPart(12, undefined), staleFixPart(20, 12), staleFixPart(undefined, 12), staleFixPart(undefined, undefined)], [{}, { staleFixMaxMinutes: 12 }, { staleFixMaxMinutes: 20 }, { staleFixMaxMinutes: 12 }, {}]);
  // Read back from a stored document.
  assert.equal(countrySettingsOf({ countries: { SE: { staleFixMaxMinutes: 45 } } } as never, "SE").staleFixMaxMinutes, 45);
});

const now = new Date().toISOString();
const row = (extra: Partial<LiveDriverRow>): LiveDriverRow => ({ driverId: "drv_1", firstName: "Anna", onlineStatus: "online", stale: false, location: { lat: 59.33, lng: 18.06, measuredAt: now }, lastFixAt: now, zoneId: "Z001", ...extra });

test("v0.18.218: the live maps say 'Old position · measured X min ago' only when the server marks the point old", () => {
  assert.equal(oldPositionMinutes({ oldPosition: true, positionAgeSeconds: 425 }), 7);
  assert.equal(oldPositionMinutes({ oldPosition: false, positionAgeSeconds: 120 }), null);
  assert.equal(oldPositionMinutes({ positionAgeSeconds: 900 }), null, "never worked out by the admin: the server decides");
  assert.equal(oldPositionMinutes(null), null);
  assert.equal(oldPositionText(7), "Old position · measured 7 min ago");
  assert.equal(oldPositionText(null), null);

  setLiveData(true);
  try {
    // The phone keeps sending its last point: received just now (not stale), measured 7 minutes ago.
    const old = presenceRecord(row({ oldPosition: true, positionAgeSeconds: 425, location: { lat: 59.33, lng: 18.06, measuredAt: now, resentAt: now } }));
    const [onDashboard] = liveDrivers([old], [], [], [], 0);
    assert.equal(onDashboard!.state, "free");
    assert.equal(onDashboard!.oldPositionMin, 7);
    assert.equal(seenText(onDashboard!), " · Old position · measured 7 min ago");
    const [marker] = liveMarkers([old], [], 0).filter((m) => m.kind === "driver");
    assert.equal(marker!.stale, false);
    assert.equal(marker!.oldPositionMin, 7);

    const [fresh] = liveDrivers([presenceRecord(row({ oldPosition: false, positionAgeSeconds: 4 }))], [], [], [], 0);
    assert.equal(fresh!.oldPositionMin, null);
    assert.equal(seenText(fresh!), " · live");
    // A server before v0.18.218 sends neither field: exactly the text of before.
    const [before] = liveDrivers([presenceRecord(row({}))], [], [], [], 0);
    assert.equal(seenText(before!), " · live");
    assert.equal(liveMarkers([presenceRecord(row({}))], [], 0).find((m) => m.kind === "driver")!.oldPositionMin, null);
  } finally {
    setLiveData(false);
  }
});

test("v0.18.218: the texts are translated (sv / fr) and the setting has its 'i' text", () => {
  for (const key of ["Old position · measured {0} min ago", "Old position of a parked car counts for", "{0} Parked cars with an old position"]) {
    assert.equal(en[key as keyof typeof en], key);
    assert.ok(sv[key as keyof typeof sv] && sv[key as keyof typeof sv] !== key, `sv: ${key}`);
    assert.ok(fr[key as keyof typeof fr] && fr[key as keyof typeof fr] !== key, `fr: ${key}`);
  }
  assert.equal(sv["Old position · measured {0} min ago" as keyof typeof sv], "Gammal position · mätt för {0} min sedan");
  const info = TIPS_INFO["tips.staleFixMaxMinutes"]!;
  assert.match(info.range, /5 to 60/);
  assert.match(info.default, /20/);
});
