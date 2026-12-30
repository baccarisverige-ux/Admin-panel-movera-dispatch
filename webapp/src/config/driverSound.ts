import { tr, type MessageKey } from "../i18n/core.ts";

/**
 * Contract v0.18.346 (contract.json#driverSound, start values configDefaults.driverSound; SOUND-VOICE-ACCESSIBILITY, owner
 * 2026-12-30, answers Q1-Q9): the start values of the driver app's Sound & voice and Accessibility switches, per country
 * (CountryRules.driverSound; a zone's own country_rules may set them, like CountryRules.chat). Admin › Pricing › Tips & limits
 * › Driver sounds. Saved with Save tips & limits, published with country_rules (settings.edit / settings.publish). The driver
 * app gets them in GET /driver/config; a driver's own choice on the phone always wins.
 * Battery levels (owner Q5+, 30 Dec): batteryWarnFirst 25 and batteryWarnSecond 15 (orange banner + spoken warning, whole
 * numbers 5-50) and batteryWarnCritical 5 (red banner, 1-20); critical < second < first, else the server answers 400
 * invalid_request reason battery_warn_order.
 * Trip voice (owner 19:05 UTC 30 Dec "Yes, one man voice, on/off only"): tripVoice, a switch, start On (replaces the
 * draft's list of 10 voices). offerSoundStart (owner ~19:20 UTC 30 Dec): the new-offer sound a driver starts with, one of
 * 11 (movera = today's); names the same in every language (owner ~19:30 UTC). The driver's own choice is read only in
 * Ride preferences (AdminDriverPreferences.offerSoundId).
 */

/** contract.json#driverSound.offerSounds.ids, in the owner's order; the name is the same in sv, fr and en. */
export const OFFER_SOUNDS = ["movera", "sonar", "echo", "hop", "twin", "ladder", "blip", "signal", "glide", "knock", "wave"] as const;
export type OfferSoundId = (typeof OFFER_SOUNDS)[number];
export const isOfferSoundId = (v: unknown): v is OfferSoundId => typeof v === "string" && (OFFER_SOUNDS as readonly string[]).includes(v);
/** The owner's names, the same in every language (Movera, Sonar, …). */
export const offerSoundName = (id: OfferSoundId): string => id.charAt(0).toUpperCase() + id.slice(1);
export type DriverSound = {
  tripVoice: boolean;
  offerSoundStart: OfferSoundId;
  tripEvents: boolean;
  deviceIssues: boolean;
  batteryWarnFirst: number;
  batteryWarnSecond: number;
  batteryWarnCritical: number;
  navigationVoice: boolean;
  navigationLower: boolean;
  alwaysPlayRequests: boolean;
  flash: boolean;
  torch: boolean;
  vibrate: boolean;
  volume: number;
};
export type DriverSoundBattery = "batteryWarnFirst" | "batteryWarnSecond" | "batteryWarnCritical";
export type DriverSoundSwitch = Exclude<keyof DriverSound, "volume" | "offerSoundStart" | DriverSoundBattery>;

/** configDefaults.driverSound of contract v0.18.346 (checked against the copy in driverSound346.test.ts). */
export const DRIVER_SOUND_DEFAULTS: DriverSound = {
  tripVoice: true,
  offerSoundStart: "movera",
  tripEvents: true,
  deviceIssues: true,
  batteryWarnFirst: 25,
  batteryWarnSecond: 15,
  batteryWarnCritical: 5,
  navigationVoice: false,
  navigationLower: false,
  alwaysPlayRequests: true,
  flash: false,
  torch: true,
  vibrate: true,
  volume: 0.7,
};
export const DRIVER_SOUND_VOLUME = { min: 0, max: 1 } as const;

/** The 3 low battery levels in %, highest first (contract.json#driverSound.settings.ranges; whole numbers). */
export const DRIVER_SOUND_BATTERY = [
  { key: "batteryWarnFirst", label: "First low battery warning", min: 5, max: 50, testId: "driver-sound-battery-first" },
  { key: "batteryWarnSecond", label: "Second low battery warning", min: 5, max: 50, testId: "driver-sound-battery-second" },
  { key: "batteryWarnCritical", label: "Red battery warning", min: 1, max: 20, testId: "driver-sound-battery-critical" },
] as const satisfies readonly { key: DriverSoundBattery; label: MessageKey; min: number; max: number; testId: string }[];

/** The switches of the card, in the order the driver app shows them. */
export const DRIVER_SOUND_SWITCHES = [
  { key: "tripVoice", label: "Trip voice" },
  { key: "tripEvents", label: "Announce trip events" },
  { key: "deviceIssues", label: "Announce device issues" },
  { key: "navigationVoice", label: "Voice navigation" },
  { key: "navigationLower", label: "Navigation 30% lower" },
  { key: "alwaysPlayRequests", label: "Always play trip requests" },
  { key: "vibrate", label: "Vibration for requests" },
  { key: "flash", label: "Screen flash for requests" },
  { key: "torch", label: "Phone light flashes too" },
] as const satisfies readonly { key: DriverSoundSwitch; label: MessageKey }[];

const obj = (raw: unknown): Record<string, unknown> => (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
const isVolume = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= DRIVER_SOUND_VOLUME.min && v <= DRIVER_SOUND_VOLUME.max;
const isLevel = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
/** critical < second < first (contract.json#driverSound.settings.order). */
export const batteryInOrder = (s: Pick<DriverSound, DriverSoundBattery>) => s.batteryWarnCritical < s.batteryWarnSecond && s.batteryWarnSecond < s.batteryWarnFirst;

/** A stored driverSound block (or nothing) as settings; anything missing or of the wrong kind reads as the start value (as the server serves it). */
export function driverSoundOf(raw: unknown): DriverSound {
  const v = obj(raw);
  const d = DRIVER_SOUND_DEFAULTS;
  const out: DriverSound = { ...d, offerSoundStart: isOfferSoundId(v["offerSoundStart"]) ? v["offerSoundStart"] : d.offerSoundStart, volume: isVolume(v["volume"]) ? v["volume"] : d.volume };
  for (const { key } of DRIVER_SOUND_SWITCHES) out[key] = typeof v[key] === "boolean" ? (v[key] as boolean) : d[key];
  for (const { key, min, max } of DRIVER_SOUND_BATTERY) out[key] = isLevel(v[key], min, max) ? (v[key] as number) : d[key];
  // Three levels out of order are served as their three start values (as the server does).
  if (!batteryInOrder(out)) Object.assign(out, { batteryWarnFirst: d.batteryWarnFirst, batteryWarnSecond: d.batteryWarnSecond, batteryWarnCritical: d.batteryWarnCritical });
  return out;
}

export function defaultDriverSound(): DriverSound {
  return { ...DRIVER_SOUND_DEFAULTS };
}

/** What stops a save (the server would answer 400 invalid_document, or invalid_request battery_warn_order). */
export function driverSoundIssues(name: string, s: DriverSound): string[] {
  const issues: string[] = [];
  if (!isOfferSoundId(s.offerSoundStart)) issues.push(tr("{0}: choose one of the 11 offer sounds.", [name]));
  if (!isVolume(s.volume)) issues.push(tr("{0}: the driver sound volume must be from 0 % to 100 %.", [name]));
  const levelsOk = DRIVER_SOUND_BATTERY.every(({ key, label, min, max }) => {
    if (isLevel(s[key], min, max)) return true;
    issues.push(tr("{0}: {1} must be a whole number from {2} % to {3} %.", [name, tr(label), String(min), String(max)]));
    return false;
  });
  if (levelsOk && !batteryInOrder(s)) issues.push(tr("{0}: the battery warnings must go down: red below the second, the second below the first.", [name]));
  return issues;
}

const onOff = (on: boolean) => (on ? tr("On") : tr("Off"));
const pct = (volume: number) => `${Math.round(volume * 100)} %`;

/** Plain-language lines of what changed, for the save dialog. */
export function driverSoundLines(before: DriverSound, after: DriverSound): string[] {
  const lines: string[] = [];
  if (before.offerSoundStart !== after.offerSoundStart) lines.push(tr("Start offer sound (driver): {0} → {1}", [offerSoundName(before.offerSoundStart), offerSoundName(after.offerSoundStart)]));
  if (before.volume !== after.volume) lines.push(tr("Driver sound volume (start value): {0} → {1}", [pct(before.volume), pct(after.volume)]));
  for (const { key, label } of DRIVER_SOUND_BATTERY) {
    if (before[key] !== after[key]) lines.push(tr("{0} (driver, start value): {1} → {2}", [tr(label), `${before[key]} %`, `${after[key]} %`]));
  }
  for (const { key, label } of DRIVER_SOUND_SWITCHES) {
    if (before[key] !== after[key]) lines.push(tr("{0} (driver, start value): {1} → {2}", [tr(label), onOff(before[key]), onOff(after[key])]));
  }
  return lines;
}

const same = (a: DriverSound, b: DriverSound) => JSON.stringify(driverSoundOf(a)) === JSON.stringify(driverSoundOf(b));

/**
 * Written only when it is not the start values or the stored document already has it, so a server older than v0.18.346
 * gets the same document as before. A stored key the panel does not know is kept (the panel's keys win).
 */
export function driverSoundPart(settings: DriverSound | undefined, stored: unknown): { driverSound?: Record<string, unknown> } {
  const has = stored !== undefined && stored !== null;
  if (settings === undefined) return has ? { driverSound: stored as Record<string, unknown> } : {};
  if (!has && same(settings, DRIVER_SOUND_DEFAULTS)) return {};
  const { tripVoice, offerSoundStart, tripEvents, deviceIssues, batteryWarnFirst, batteryWarnSecond, batteryWarnCritical, navigationVoice, navigationLower, alwaysPlayRequests, flash, torch, vibrate, volume } = settings;
  return { driverSound: { ...obj(stored), tripVoice, offerSoundStart, tripEvents, deviceIssues, batteryWarnFirst, batteryWarnSecond, batteryWarnCritical, navigationVoice, navigationLower, alwaysPlayRequests, flash, torch, vibrate, volume } };
}
