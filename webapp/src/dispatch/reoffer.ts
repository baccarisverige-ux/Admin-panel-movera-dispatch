import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * "Coming back to a driver" (job 34, contract v0.18.241, contract.json#dispatchReoffer; owner 2026-11-30 "Yes, build"):
 * DispatchDocument.reoffer per zone. A driver declined a ride or let its offer run out: may the same ride come to that
 * driver again in this search, as which kind, after how many other drivers and after how long. The start values are the
 * rounds without it, so an untouched zone sends nothing.
 */
export type ReofferAs = "either" | "exclusive" | "radar";
export type ReofferRules = { afterExclusive: boolean; afterRadar: boolean; as: ReofferAs; othersFirst: { on: boolean; drivers: number }; waitSeconds: number };

const SPEC = contract.dispatchReoffer as unknown as { defaults: ReofferRules; ranges: { othersFirstDrivers: [number, number]; waitSeconds: [number, number] }; asValues: ReofferAs[] };
export const REOFFER_DEFAULT: ReofferRules = SPEC.defaults;
export const REOFFER_RANGES = SPEC.ranges;
/** What the wait starts at when it is switched on (0 = off). */
export const REOFFER_WAIT_START = 30;

const whole = (value: unknown, [min, max]: readonly [number, number]): value is number => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** As the server reads it: a field left out or wrong is its start value. */
export function reofferOf(stored: unknown): ReofferRules {
  const r = objectOf(stored);
  const others = objectOf(r["othersFirst"]);
  const drivers = others["drivers"];
  return {
    afterExclusive: r["afterExclusive"] !== false,
    afterRadar: r["afterRadar"] !== false,
    as: SPEC.asValues.includes(r["as"] as ReofferAs) ? (r["as"] as ReofferAs) : REOFFER_DEFAULT.as,
    othersFirst: whole(drivers, SPEC.ranges.othersFirstDrivers) ? { on: others["on"] === true, drivers } : { ...REOFFER_DEFAULT.othersFirst },
    waitSeconds: whole(r["waitSeconds"], SPEC.ranges.waitSeconds) ? r["waitSeconds"] : REOFFER_DEFAULT.waitSeconds,
  };
}

export const sameReoffer = (a: ReofferRules, b: ReofferRules): boolean => JSON.stringify(reofferOf(a)) === JSON.stringify(reofferOf(b));

/** The document's part: only when it was changed, or when the document has one (a kept key: left out = the old one stays). */
export function reofferPart(rules: ReofferRules, base: Record<string, unknown> | null): { reoffer?: ReofferRules } {
  return (base && "reoffer" in base) || !sameReoffer(rules, REOFFER_DEFAULT) ? { reoffer: structuredClone(rules) } : {};
}

export function reofferIssues({ othersFirst, waitSeconds }: ReofferRules): string[] {
  const issues: string[] = [];
  if (!whole(othersFirst.drivers, SPEC.ranges.othersFirstDrivers)) issues.push("Coming back to a driver: other drivers first must be 1 to 10 whole drivers.");
  if (!whole(waitSeconds, SPEC.ranges.waitSeconds)) issues.push("Coming back to a driver: the wait must be 0 to 600 whole seconds.");
  return issues;
}

export type ReofferWarning = "limitOne" | "exclusiveOff" | "radarOff" | "waitTooLong";
/** Why the ride can never come back with these values. A warning only: the server takes them. */
export function reofferWarnings(zone: { reoffer: ReofferRules; reaskLimit: number; searchStopAfterMin: number; exclusive: { on: boolean }; radar: { on: boolean } }): ReofferWarning[] {
  const { afterExclusive, afterRadar, as, waitSeconds } = zone.reoffer;
  if (!afterExclusive && !afterRadar) return [];
  if (zone.reaskLimit === 1) return ["limitOne"];
  return [
    ...(as === "exclusive" && !zone.exclusive.on ? ["exclusiveOff" as const] : []),
    ...(as === "radar" && !zone.radar.on ? ["radarOff" as const] : []),
    ...(waitSeconds >= zone.searchStopAfterMin * 60 ? ["waitTooLong" as const] : []),
  ];
}

/** A server from before it would drop these values or keep them unread, so it is not sent any. */
export const REOFFER_SINCE = "0.18.241";
export const REOFFER_SERVER_OLD = "Coming back to a driver: the server must be updated before you can change this. Nothing was saved.";

export const REOFFER_LABELS: Record<string, string> = {
  "reoffer.afterExclusive": "After an Exclusive he declined or ignored",
  "reoffer.afterRadar": "After a Radar offer he declined or ignored",
  "reoffer.as": "How it comes back",
  "reoffer.othersFirst.on": "Other drivers first",
  "reoffer.othersFirst.drivers": "Other drivers first, drivers",
  "reoffer.waitSeconds": "Wait before it comes back",
};
const AS_WORDS: Record<ReofferAs, string> = { either: "As before", exclusive: "As Exclusive", radar: "As Radar" };
/** A value in the "See changes" list; null = the usual words. */
export function reofferWords(path: string, value: unknown): string | null {
  if (path === "reoffer.afterExclusive" || path === "reoffer.afterRadar") return value === true ? "Yes" : "No";
  if (path === "reoffer.as") return AS_WORDS[value as ReofferAs] ?? null;
  if (path === "reoffer.waitSeconds") return value === 0 ? "off" : `${String(value)} s`;
  return null;
}
