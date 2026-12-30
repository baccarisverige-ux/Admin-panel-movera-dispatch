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
 */
export const DRIVER_SOUND_VOICES = ["clear", "calm", "warm", "fast", "soft", "deep", "bright", "slow", "low", "strong"] as const;
export type DriverSoundVoice = (typeof DRIVER_SOUND_VOICES)[number];
export type DriverSound = {
  voiceId: DriverSoundVoice;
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
export type DriverSoundSwitch = Exclude<keyof DriverSound, "voiceId" | "volume" | DriverSoundBattery>;

/** configDefaults.driverSound of contract v0.18.346 (checked against the copy in driverSound346.test.ts). */
export const DRIVER_SOUND_DEFAULTS: DriverSound = {
  voiceId: "clear",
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

/** The owner's names of the 10 voices (Q3), in the admin's language. */
export const DRIVER_SOUND_VOICE_LABEL: Record<DriverSoundVoice, MessageKey> = {
  clear: "Clear voice",
  calm: "Calm voice",
  warm: "Warm voice",
  fast: "Fast voice",
  soft: "Soft voice",
  deep: "Deep voice",
  bright: "Bright voice",
  slow: "Slow voice",
  low: "Low voice",
  strong: "Strong voice",
};

/** The switches of the card, in the order the driver app shows them. */
export const DRIVER_SOUND_SWITCHES = [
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
const isVoice = (v: unknown): v is DriverSoundVoice => typeof v === "string" && (DRIVER_SOUND_VOICES as readonly string[]).includes(v);
const isVolume = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= DRIVER_SOUND_VOLUME.min && v <= DRIVER_SOUND_VOLUME.max;
const isLevel = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
/** critical < second < first (contract.json#driverSound.settings.order). */
export const batteryInOrder = (s: Pick<DriverSound, DriverSoundBattery>) => s.batteryWarnCritical < s.batteryWarnSecond && s.batteryWarnSecond < s.batteryWarnFirst;

/** A stored driverSound block (or nothing) as settings; anything missing or of the wrong kind reads as the start value (as the server serves it). */
export function driverSoundOf(raw: unknown): DriverSound {
  const v = obj(raw);
  const d = DRIVER_SOUND_DEFAULTS;
  const out: DriverSound = { ...d, voiceId: isVoice(v["voiceId"]) ? v["voiceId"] : d.voiceId, volume: isVolume(v["volume"]) ? v["volume"] : d.volume };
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
  if (!isVoice(s.voiceId)) issues.push(tr("{0}: choose one of the 10 driver voices.", [name]));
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
  if (before.voiceId !== after.voiceId) lines.push(tr("Driver voice (start value): {0} → {1}", [tr(DRIVER_SOUND_VOICE_LABEL[before.voiceId]), tr(DRIVER_SOUND_VOICE_LABEL[after.voiceId])]));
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
  const { voiceId, tripEvents, deviceIssues, batteryWarnFirst, batteryWarnSecond, batteryWarnCritical, navigationVoice, navigationLower, alwaysPlayRequests, flash, torch, vibrate, volume } = settings;
  return { driverSound: { ...obj(stored), voiceId, tripEvents, deviceIssues, batteryWarnFirst, batteryWarnSecond, batteryWarnCritical, navigationVoice, navigationLower, alwaysPlayRequests, flash, torch, vibrate, volume } };
}
