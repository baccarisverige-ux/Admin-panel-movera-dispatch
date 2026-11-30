import contract from "../../../contracts/contract.json" with { type: "json" };
import type { ReofferAs, ReofferRules } from "./rules/model.ts";

/**
 * v0.18.190 (owner 2026-11-29 "Coming back to a driver", 2026-11-30 "Yes, build"; contract.json#dispatchReoffer):
 * DispatchDocument.reoffer read from and written to the server document. The defaults are the server's behaviour
 * before v0.18.190, so a zone that never touched the card publishes no `reoffer` at all.
 */
type Spec = { defaults: ReofferRules; ranges: { othersFirstDrivers: [number, number]; waitSeconds: [number, number] }; asValues: ReofferAs[] };
const SPEC = (contract as unknown as { dispatchReoffer: Spec }).dispatchReoffer;
export const REOFFER_DEFAULT: ReofferRules = SPEC.defaults;
export const REOFFER_RANGES = SPEC.ranges;

const int = (v: unknown, [lo, hi]: [number, number]) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** A document's (or a saved draft's) reoffer over `fallback`; a missing or bad value keeps the fallback's. */
export function reofferFromDoc(raw: unknown, fallback: ReofferRules = REOFFER_DEFAULT): ReofferRules {
  const r = (raw && typeof raw === "object" ? raw : {}) as { afterExclusive?: unknown; afterRadar?: unknown; as?: unknown; othersFirst?: { on?: unknown; drivers?: unknown }; waitSeconds?: unknown };
  return {
    afterExclusive: typeof r.afterExclusive === "boolean" ? r.afterExclusive : fallback.afterExclusive,
    afterRadar: typeof r.afterRadar === "boolean" ? r.afterRadar : fallback.afterRadar,
    as: SPEC.asValues.includes(r.as as ReofferAs) ? (r.as as ReofferAs) : fallback.as,
    othersFirst: {
      on: typeof r.othersFirst?.on === "boolean" ? r.othersFirst.on : fallback.othersFirst.on,
      drivers: int(r.othersFirst?.drivers, SPEC.ranges.othersFirstDrivers) ?? fallback.othersFirst.drivers,
    },
    waitSeconds: int(r.waitSeconds, SPEC.ranges.waitSeconds) ?? fallback.waitSeconds,
  };
}

export function reofferToDoc(r: ReofferRules): ReofferRules {
  return { afterExclusive: r.afterExclusive, afterRadar: r.afterRadar, as: r.as, othersFirst: { on: r.othersFirst.on, drivers: r.othersFirst.drivers }, waitSeconds: r.waitSeconds };
}

export function reofferIsDefault(r: ReofferRules): boolean {
  return JSON.stringify(reofferToDoc(r)) === JSON.stringify(reofferToDoc(REOFFER_DEFAULT));
}
