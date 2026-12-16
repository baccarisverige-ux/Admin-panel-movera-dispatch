import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * v0.18.228 (contract.json#debtWallet.settings / settingsDefaults; owner W1-W2 2026-12-15): per zone, the daily card
 * debt tries: on / off, tries per day (1-3) and max tries (1-8), defaults from configDefaults.cardDebtRetry (on, 1, 8).
 * Sent as the rider document's cardDebtRetry by the zone's Dispatch publish (DriverAppConfig has none). The same
 * reading rules as the server: a missing or bad value = the default.
 */
export type CardDebtRetry = { enabled: boolean; triesPerDay: number; maxTries: number };
const D = (contract as unknown as { configDefaults?: { cardDebtRetry?: CardDebtRetry } }).configDefaults?.cardDebtRetry;
export const CARD_DEBT_RETRY_DEFAULTS: CardDebtRetry = { enabled: D?.enabled ?? true, triesPerDay: D?.triesPerDay ?? 1, maxTries: D?.maxTries ?? 8 };
export const TRIES_PER_DAY_MIN = 1;
export const TRIES_PER_DAY_MAX = 3;
export const MAX_TRIES_MIN = 1;
export const MAX_TRIES_MAX = 8;
const whole = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
/** The zone's value as the server reads it: a missing or out-of-range value is its default. */
export function cardDebtRetryOf(v: unknown): CardDebtRetry {
  const r = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return {
    enabled: typeof r["enabled"] === "boolean" ? r["enabled"] : CARD_DEBT_RETRY_DEFAULTS.enabled,
    triesPerDay: whole(r["triesPerDay"], 1, 3) ? (r["triesPerDay"] as number) : CARD_DEBT_RETRY_DEFAULTS.triesPerDay,
    maxTries: whole(r["maxTries"], 1, 8) ? (r["maxTries"] as number) : CARD_DEBT_RETRY_DEFAULTS.maxTries,
  };
}
/** The server's check (400 invalid_card_debt_retry) mirrored before a save. Null = valid. */
export function cardDebtRetryProblem(v: CardDebtRetry): string | null {
  if (typeof v.enabled !== "boolean") return "Card debt retries: on or off.";
  if (!whole(v.triesPerDay, 1, 3)) return "Tries per day must be 1 to 3.";
  if (!whole(v.maxTries, 1, 8)) return "Max tries must be 1 to 8.";
  return null;
}

/** A typed number made whole and kept inside its range. */
export function clampTries(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Change-list labels (Dispatch publish review). */
export const CARD_DEBT_RETRY_LABELS: Record<string, string> = {
  "cardDebtRetry.enabled": "Card debt: daily tries on the card",
  "cardDebtRetry.triesPerDay": "Card debt: tries per day",
  "cardDebtRetry.maxTries": "Card debt: max tries",
};
