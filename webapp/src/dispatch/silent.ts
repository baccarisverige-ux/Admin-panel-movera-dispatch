/**
 * Contract v0.18.220 (contract.json#silentWhileOnline): a driver who closes the app while online stops sending
 * positions. The server leaves him out of nearby cars and offers after silentExcludeSeconds (20-120, default 35),
 * sends one "You're still online" push after silentPushSeconds (40-300, default 75; must be later than the first), and
 * sets him offline after noFixMinutes as before. DriverAppConfig.offers.autoOffline, per zone.
 * Admin › Dispatch › card "Set offline without position". Not set in the zone = the server's default; the server keeps
 * a stored value when a save leaves it out (kept keys).
 */
export const SILENT_RANGES = { silentExcludeSeconds: { min: 20, max: 120, default: 35 }, silentPushSeconds: { min: 40, max: 300, default: 75 } } as const;
/** v0.18.303 (contract.json#silentOnRide.settings): before pickup, tell staff and the rider after this many minutes without position. silentRideOn not set = off. */
export const SILENT_RIDE_MINUTES = { min: 2, max: 15, default: 3 } as const;
const okMinutes = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= SILENT_RIDE_MINUTES.min && value <= SILENT_RIDE_MINUTES.max;
export type SilentKey = keyof typeof SILENT_RANGES;
export type SilentSettings = { silentExcludeSeconds?: number; silentPushSeconds?: number; silentRideOn?: boolean; silentRideMinutes?: number };

const ok = (key: SilentKey, value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= SILENT_RANGES[key].min && value <= SILENT_RANGES[key].max;

/** The value the form shows: the zone's, else the default. */
export const silentValue = (settings: SilentSettings, key: SilentKey): number => settings[key] ?? SILENT_RANGES[key].default;

/** From a stored offers.autoOffline block: each key only when it is stored and valid (else not set = the default). */
export function silentFromDoc(autoOffline: unknown): SilentSettings {
  const raw = (autoOffline && typeof autoOffline === "object" ? autoOffline : {}) as Record<string, unknown>;
  return { ...(ok("silentExcludeSeconds", raw["silentExcludeSeconds"]) ? { silentExcludeSeconds: raw["silentExcludeSeconds"] } : {}), ...(ok("silentPushSeconds", raw["silentPushSeconds"]) ? { silentPushSeconds: raw["silentPushSeconds"] } : {}), ...(typeof raw["silentRideOn"] === "boolean" ? { silentRideOn: raw["silentRideOn"] } : {}), ...(okMinutes(raw["silentRideMinutes"]) ? { silentRideMinutes: raw["silentRideMinutes"] } : {}) };
}

/** The document part: a key is written only when the zone has it set (a server before v0.18.220 gets the same document as before). */
export function silentPart(settings: SilentSettings): SilentSettings {
  return { ...(settings.silentExcludeSeconds !== undefined ? { silentExcludeSeconds: settings.silentExcludeSeconds } : {}), ...(settings.silentPushSeconds !== undefined ? { silentPushSeconds: settings.silentPushSeconds } : {}), ...(settings.silentRideOn !== undefined ? { silentRideOn: settings.silentRideOn } : {}), ...(settings.silentRideMinutes !== undefined ? { silentRideMinutes: settings.silentRideMinutes } : {}) };
}

/** What stops a save (the server would answer 400 invalid_document). English, like the other dispatch checks. */
export function silentIssues(settings: SilentSettings): string[] {
  const issues: string[] = [];
  if (settings.silentExcludeSeconds !== undefined && !ok("silentExcludeSeconds", settings.silentExcludeSeconds)) issues.push("Leave out of offers without position: must be 20 to 120 whole seconds.");
  if (settings.silentPushSeconds !== undefined && !ok("silentPushSeconds", settings.silentPushSeconds)) issues.push("Remind by push without position: must be 40 to 300 whole seconds.");
  if (!issues.length && (settings.silentExcludeSeconds !== undefined || settings.silentPushSeconds !== undefined) && silentValue(settings, "silentPushSeconds") <= silentValue(settings, "silentExcludeSeconds")) issues.push("Remind by push without position: must be later than leaving the driver out of offers.");
  if (settings.silentRideMinutes !== undefined && !okMinutes(settings.silentRideMinutes)) issues.push("Tell staff and the rider when the phone is silent before pickup: must be 2 to 15 whole minutes.");
  return issues;
}
