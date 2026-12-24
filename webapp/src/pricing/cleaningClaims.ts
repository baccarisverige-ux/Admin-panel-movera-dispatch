import contract from "../../../contracts/contract.json" with { type: "json" };
import { tr } from "../i18n/index.ts";

/**
 * Contract 0.18.259 (contract.json#cleaningClaims.setting; owner decisions 185-188): per zone in the zone's pricing
 * document, PricingFees.cleaningClaims { on (drivers may ask), chargeOn (customers may pay in the app), askWithinHours
 * (1-72) }. Off by default: nothing changes until an admin switches a zone on. On in a currency without a maximum
 * (pricing.cleaningFeeMax.maxMinor, e.g. TND) is refused by the server (400 invalid_document); the admin says so first.
 */
export type CleaningClaims = { on: boolean; chargeOn: boolean; askWithinHours: number };

export const CLEANING_ASK_HOURS = { min: 1, max: 72 } as const;

const D = contract.configDefaults as unknown as { cleaningClaimsOn?: boolean; cleaningClaimsChargeOn?: boolean; cleaningClaimAskHours?: number };
const validHours = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= CLEANING_ASK_HOURS.min && value <= CLEANING_ASK_HOURS.max;

export const DEFAULT_CLEANING_CLAIMS: CleaningClaims = {
  on: typeof D.cleaningClaimsOn === "boolean" ? D.cleaningClaimsOn : false,
  chargeOn: typeof D.cleaningClaimsChargeOn === "boolean" ? D.cleaningClaimsChargeOn : false,
  askWithinHours: validHours(D.cleaningClaimAskHours) ? D.cleaningClaimAskHours : 24,
};

/** The served value, field by field; a missing or bad field is the default (an older server or document). */
export function cleaningClaimsOf(raw: unknown): CleaningClaims {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    on: typeof r["on"] === "boolean" ? r["on"] : DEFAULT_CLEANING_CLAIMS.on,
    chargeOn: typeof r["chargeOn"] === "boolean" ? r["chargeOn"] : DEFAULT_CLEANING_CLAIMS.chargeOn,
    askWithinHours: validHours(r["askWithinHours"]) ? r["askWithinHours"] : DEFAULT_CLEANING_CLAIMS.askWithinHours,
  };
}

const MAX = ((contract as unknown as { pricing?: { cleaningFeeMax?: { maxMinor?: Record<string, number> } } }).pricing?.cleaningFeeMax?.maxMinor ?? {});

/** The highest claim in a currency (minor units), or null when the currency has none (claims cannot be switched on). */
export function cleaningMaxMinor(currency: string): number | null {
  const value = MAX[currency];
  return typeof value === "number" && value > 0 ? value : null;
}

/** Why this value cannot be saved, or null. */
export function cleaningClaimsIssue(value: CleaningClaims, currency: string): string | null {
  if (value.on && cleaningMaxMinor(currency) === null) return tr("Cleaning fee claims cannot be on here: this currency has no maximum.");
  if (!validHours(value.askWithinHours)) return tr("Ask within must be {0} to {1} hours.", [String(CLEANING_ASK_HOURS.min), String(CLEANING_ASK_HOURS.max)]);
  return null;
}
