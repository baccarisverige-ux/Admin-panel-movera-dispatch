import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * Contract v0.18.24 (owner 2026-11-04 "Yes, admin setting", contract.json#rateLimit): the general write limit per
 * country, in CountryRules.limits of the country's Standard (standard-XX). The server reads it within about a minute;
 * its env value stays the floor (staging keeps its higher limits).
 */
export const CHANGE_LIMIT_FIELDS = ["writesPerUserPerMinute", "writesPerAddressPerMinute"] as const;
/** L-ADMIN-LIMIT-FIELDS (contract.json#countryLimits, v0.18.14): sign-in codes (the phone's country) and uploads (the driver's). */
export const SIGN_IN_LIMIT_FIELDS = ["wrongCodesPerDay", "codesPerPhonePerHour", "codesPerAddressPerHour", "uploadsPerHour"] as const;
export const REQUEST_LIMIT_FIELDS = [...CHANGE_LIMIT_FIELDS, ...SIGN_IN_LIMIT_FIELDS] as const;
export type RequestLimitField = (typeof REQUEST_LIMIT_FIELDS)[number];
export type RequestLimits = Record<RequestLimitField, number>;

const SPEC = (contract as unknown as { countryLimits: { defaults: Record<string, number>; ranges: Record<string, [number, number]> } }).countryLimits;
const ofEach = <T>(values: Record<string, T>) => Object.fromEntries(REQUEST_LIMIT_FIELDS.map((field) => [field, values[field]!])) as Record<RequestLimitField, T>;
export const REQUEST_LIMIT_DEFAULTS: RequestLimits = ofEach(SPEC.defaults);
export const REQUEST_LIMIT_RANGES: Record<RequestLimitField, [number, number]> = ofEach(SPEC.ranges);

export const REQUEST_LIMIT_LABEL: Record<RequestLimitField, string> = {
  writesPerUserPerMinute: "Changes per signed-in user per minute",
  writesPerAddressPerMinute: "Changes per internet address per minute (not signed in)",
  wrongCodesPerDay: "Wrong sign-in codes per phone number per day",
  codesPerPhonePerHour: "Sign-in codes per phone number per hour",
  codesPerAddressPerHour: "Sign-in codes per internet address per hour",
  uploadsPerHour: "Document uploads per driver per hour",
};

type Doc = Record<string, unknown>;

/** The limits in a CountryRules document; a missing or out-of-range value reads as the contract default. */
export function requestLimitsOf(document: Doc | null | undefined): RequestLimits {
  const raw = ((document?.["limits"] ?? {}) as Record<string, unknown>) ?? {};
  const out = { ...REQUEST_LIMIT_DEFAULTS };
  for (const field of REQUEST_LIMIT_FIELDS) {
    const value = raw[field];
    if (requestLimitIssue(field, value) === null) out[field] = value as number;
  }
  return out;
}

/** Why a value cannot be saved (an English text for tr), or null when it can. */
export function requestLimitIssue(field: RequestLimitField, value: unknown): string | null {
  const [min, max] = REQUEST_LIMIT_RANGES[field];
  if (typeof value !== "number" || !Number.isInteger(value)) return "Enter a whole number.";
  if (value < min || value > max) return `Between ${min} and ${max}.`;
  return null;
}

/** Only what was changed: a save never writes a limit nobody touched. */
export function changedLimits(saved: RequestLimits, shown: RequestLimits): Partial<RequestLimits> {
  return Object.fromEntries(REQUEST_LIMIT_FIELDS.filter((field) => shown[field] !== saved[field]).map((field) => [field, shown[field]]));
}

/** The Standard's document with these limits; every other field and every other limit stays as the server has it. */
export function withRequestLimits(document: Doc, limits: Partial<RequestLimits>): Doc {
  const current = (document["limits"] && typeof document["limits"] === "object" ? document["limits"] : {}) as Doc;
  return { ...document, limits: { ...current, ...limits } };
}
