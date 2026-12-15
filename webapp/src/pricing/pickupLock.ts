import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * v0.18.222 (contract.json#pickupLock, Fable 2 M11): the pickup circle of a pricing document, PricingDocument.pickupLock
 * { meters, source }. The server always serves it to the admin (pickupLock.adminRead): meters = the radius that applies,
 * source = own (this document stores it) | standard (a zone without its own value follows its country standard) |
 * default (nobody stores it, 300). source is served only and never sent.
 *
 * A save writes the key ONLY when the admin changed it in that save (configDocs.keptKeys.pricing keeps a stored value
 * the save leaves out, and with none stored none is written): sending the served value back would turn a zone's
 * inherited country value into its own. "Follow country" on a zone = the key left out and removeKeys ["pickupLock"]
 * (pickupLock.radius.useStandard).
 */
export type PickupLockSource = "own" | "standard" | "default";
export type PickupLock = { meters: number; source: PickupLockSource };

type Range = { min: number; max: number; default: number };
const RANGE = (contract as unknown as { pickupLock?: { meterRange?: Range } }).pickupLock?.meterRange ?? { min: 0, max: 1000, default: 300 };
export const PICKUP_LOCK_METERS: Readonly<Range> = RANGE;
const SOURCES: readonly PickupLockSource[] = ["own", "standard", "default"];

const isWhole = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= RANGE.min && value <= RANGE.max;

/**
 * The served pickupLock as the page holds it; undefined when the server did not serve it (an older server: the page
 * then shows no control and never sends the key). On a zone that uses its country standard the value is the
 * country's, so it is never the zone's own.
 */
export function pickupLockOfServed(raw: unknown, onStandard = false): PickupLock | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const meters = (raw as { meters?: unknown }).meters;
  if (!isWhole(meters)) return undefined;
  const served = (raw as { source?: unknown }).source;
  const source: PickupLockSource = SOURCES.includes(served as PickupLockSource) ? (served as PickupLockSource) : "own";
  return { meters, source: onStandard && source === "own" ? "standard" : source };
}

/** What a save must do with pickupLock: nothing (left out), write { meters }, or follow the country (removeKeys). */
export type PickupLockChange = null | { meters: number } | "follow";

/**
 * Compares the page's value before and after the admin's edit (the server's read vs the draft being published).
 * Fable 2 follow-up B: a typed value is compared with the SERVED one: when it equals what the zone (or Standard) already
 * gets (its country's value, or the built-in 300), nothing is sent and the zone keeps following.
 */
export function pickupLockChange(before: PickupLock | undefined, after: PickupLock | undefined): PickupLockChange {
  if (!after) return null;
  const wasOwn = before?.source === "own";
  if (after.source === "own") return before?.meters !== after.meters ? { meters: after.meters } : null;
  return wasOwn ? "follow" : null;
}

/** The document to send for a change: pickupLock left out unless the admin set a value; follow adds removeKeys. */
export function withPickupLockChange(document: Record<string, unknown>, change: PickupLockChange): { document: Record<string, unknown>; removeKeys?: string[] } {
  const next = { ...document };
  delete next["pickupLock"];
  if (change === "follow") return { document: next, removeKeys: ["pickupLock"] };
  if (change) next["pickupLock"] = { meters: change.meters };
  return { document: next };
}

/** A whole number of metres in the contract's range, or the problem text. */
export function pickupLockProblem(lock: PickupLock | undefined): string | null {
  if (!lock || lock.source !== "own") return null;
  return isWhole(lock.meters) ? null : "Set pickup circle must be whole metres from 0 to 1000.";
}

/** The History line of a change, or null. */
export function pickupLockLine(before: PickupLock | undefined, after: PickupLock | undefined): string | null {
  const change = pickupLockChange(before, after);
  if (change === null) return null;
  if (change === "follow") return "Set pickup circle: follows the country";
  return `Set pickup circle (m) ${before ? (before.source === "own" ? String(before.meters) : `country ${before.meters}`) : "-"} → ${change.meters}`;
}
