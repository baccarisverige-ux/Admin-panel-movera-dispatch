import { tr } from "../i18n/core.ts";

/**
 * Contract v0.18.189 (contract.json#biometricSignIn; owner 2026-11-29 "Build now", "SMS only the first time to sign in.
 * After Face ID is registered, no SMS is needed again"): CountryRules.biometricSignIn { enabled, maxAgeDays } of the
 * COUNTRY STANDARD only. Never saved = on, no maximum age (configDefaults.biometricSignIn). Admin › Pricing ›
 * Tips & limits › card "Face ID sign-in". maxAgeDays null = no limit; 1-365 = days since the last SMS sign-in on a phone.
 */
/** v0.18.195 (owner 2026-12-02): + askScreen (the Face ID choice screen, default on) and invitePush (the one-time push, default off). */
/** Owner 2026-12-02 answer 3: + askAgainDays ("Ställ in senare" asks once more after these days; default 30, 7-180). */
export type BiometricSignIn = { enabled: boolean; maxAgeDays: number | null; askScreen: boolean; invitePush: boolean; askAgainDays: number; autoScan: boolean; keepAfterSignOut: boolean };
export const BIOMETRIC_SIGN_IN_DEFAULT: BiometricSignIn = { enabled: true, maxAgeDays: null, askScreen: true, invitePush: false, askAgainDays: 30, autoScan: true, keepAfterSignOut: true };
export const BIOMETRIC_MAX_AGE = { min: 1, max: 365 } as const;
export const BIOMETRIC_ASK_AGAIN = { min: 7, max: 180 } as const;

const askAgainOk = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= BIOMETRIC_ASK_AGAIN.min && value <= BIOMETRIC_ASK_AGAIN.max;

const ageOk = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= BIOMETRIC_MAX_AGE.min && value <= BIOMETRIC_MAX_AGE.max;

/** The stored block; anything missing or wrong is the default (the server reads it the same way). */
export function biometricSignInOf(raw: unknown): BiometricSignIn {
  const value = (raw && typeof raw === "object" ? raw : {}) as { enabled?: unknown; maxAgeDays?: unknown; askScreen?: unknown; invitePush?: unknown; askAgainDays?: unknown; autoScan?: unknown; keepAfterSignOut?: unknown };
  return {
    enabled: typeof value.enabled === "boolean" ? value.enabled : BIOMETRIC_SIGN_IN_DEFAULT.enabled,
    maxAgeDays: ageOk(value.maxAgeDays) ? value.maxAgeDays : null,
    askScreen: typeof value.askScreen === "boolean" ? value.askScreen : BIOMETRIC_SIGN_IN_DEFAULT.askScreen,
    invitePush: typeof value.invitePush === "boolean" ? value.invitePush : BIOMETRIC_SIGN_IN_DEFAULT.invitePush,
    askAgainDays: askAgainOk(value.askAgainDays) ? value.askAgainDays : BIOMETRIC_SIGN_IN_DEFAULT.askAgainDays,
    // Owner 2026-12-02 "Yes, automatic": the scan starts by itself on the sign-in screen.
    autoScan: typeof value.autoScan === "boolean" ? value.autoScan : BIOMETRIC_SIGN_IN_DEFAULT.autoScan,
    // v0.18.199 (owner 2026-12-03 "Keep Face ID after logout"): a plain sign-out keeps the phone's Face ID.
    keepAfterSignOut: typeof value.keepAfterSignOut === "boolean" ? value.keepAfterSignOut : BIOMETRIC_SIGN_IN_DEFAULT.keepAfterSignOut,
  };
}

/** What stops a save (the server would answer 400 invalid_document). */
export function biometricSignInIssues(name: string, value: BiometricSignIn): string[] {
  const issues = value.maxAgeDays === null || ageOk(value.maxAgeDays) ? [] : [tr("{0} Face ID: days without SMS must be empty (no limit) or a whole number from {1} to {2}.", [name, BIOMETRIC_MAX_AGE.min, BIOMETRIC_MAX_AGE.max])];
  if (!askAgainOk(value.askAgainDays)) issues.push(tr("{0} Face ID: ask again after must be a whole number of days from {1} to {2}.", [name, BIOMETRIC_ASK_AGAIN.min, BIOMETRIC_ASK_AGAIN.max]));
  return issues;
}

const ageLabel = (days: number | null): string => (days === null ? tr("no limit") : tr("{0} days", [days]));

/** The save dialog lines when the switch or the maximum age changes. */
export function biometricSignInLines(before: BiometricSignIn, after: BiometricSignIn): string[] {
  const lines: string[] = [];
  if (before.enabled !== after.enabled) lines.push(tr("Face ID sign-in: {0} → {1}", [tr(before.enabled ? "on" : "off"), tr(after.enabled ? "on" : "off")]));
  if (before.maxAgeDays !== after.maxAgeDays) lines.push(tr("Days without SMS: {0} → {1}", [ageLabel(before.maxAgeDays), ageLabel(after.maxAgeDays)]));
  if (before.askScreen !== after.askScreen) lines.push(tr("Face ID question screen: {0} → {1}", [tr(before.askScreen ? "on" : "off"), tr(after.askScreen ? "on" : "off")]));
  if (before.invitePush !== after.invitePush) lines.push(tr("Face ID push to existing accounts: {0} → {1}", [tr(before.invitePush ? "on" : "off"), tr(after.invitePush ? "on" : "off")]));
  if (before.askAgainDays !== after.askAgainDays) lines.push(tr("Ask again after: {0} → {1}", [tr("{0} days", [before.askAgainDays]), tr("{0} days", [after.askAgainDays])]));
  if (before.autoScan !== after.autoScan) lines.push(tr("Start Face ID automatically: {0} → {1}", [tr(before.autoScan ? "on" : "off"), tr(after.autoScan ? "on" : "off")]));
  if (before.keepAfterSignOut !== after.keepAfterSignOut) lines.push(tr("Keep Face ID after logging out: {0} → {1}", [tr(before.keepAfterSignOut ? "on" : "off"), tr(after.keepAfterSignOut ? "on" : "off")]));
  return lines;
}
