/**
 * v0.18.222 (contract.json#pickupLock; owner rules 2026-12-13): "Set pickup circle: price kept, no new lookup within X m" (owner order 2026-12-14:
 * a circle on Set pickup; inside it no new price and no Google call; was "Pin move before booking: price never higher").
 * PricingDocument.pickupLock { meters } (0-1000 whole metres, default 300, 0 = off): when the rider moves the pickup pin
 * on the confirm sheet within this distance (same zone, same airport fee) they never pay more than the first price.
 *
 * What the server serves (pickupLock.adminRead): every GET /admin/config/pricing from v0.18.222 carries
 * pickupLock { meters, source }: source own (this document stores it) | standard (a zone document without it; its
 * country standard stores it) | default (neither: 300). An older server serves no pickupLock: the setting is then
 * shown read-only and never sent (an older schema could refuse an unknown key).
 *
 * What the admin sends (radius.useStandard, configDocs.keptKeys.pricing): { meters } only when the admin edited it or
 * the document already stores its own; never `source`; a zone's "Use country standard" sends the document without the
 * key plus removeKeys ["pickupLock"]. Leaving the key out otherwise keeps whatever the server stores.
 */

export const PICKUP_LOCK = { default: 300, min: 0, max: 1000 } as const;

export type PickupLockSource = "own" | "standard" | "default";

/** The setting as the page holds it. In a zone book, null = the server does not serve it (older server); kept as null, not
 * deleted, so the store normaliser (which fills missing fees from the demo defaults) cannot bring the default back. */
export type PickupLockState = {
  /** The value shown and edited. */
  meters: number;
  /** Where the served value came from. */
  source: PickupLockSource;
  /** The value as served, to tell an edit from an untouched field. */
  served: number;
  /** A zone's "Use country standard" was pressed: the next publish removes the zone's own value. */
  useStandard?: boolean;
};

const SOURCES: readonly PickupLockSource[] = ["own", "standard", "default"];

/**
 * The served pickupLock of a pricing document, or null when the server serves none (older server). `onStandard`: the
 * zone uses its country standard (draft usesStandard), so a served "own" is the standard's own value, read as
 * "standard" (the zone follows the country and never re-sends it as its own; Fable 2 M11 hardening).
 */
export function pickupLockOf(doc: Record<string, unknown> | null | undefined, onStandard = false): PickupLockState | null {
  const raw = doc?.["pickupLock"];
  if (!raw || typeof raw !== "object") return null;
  const { meters, source } = raw as { meters?: unknown; source?: unknown };
  const value = typeof meters === "number" && Number.isInteger(meters) && meters >= PICKUP_LOCK.min && meters <= PICKUP_LOCK.max ? meters : PICKUP_LOCK.default;
  // A document that stores it but a server that did not mark the source (never expected): treat as the document's own.
  const from = SOURCES.includes(source as PickupLockSource) ? (source as PickupLockSource) : "own";
  return { meters: value, source: onStandard && from === "own" ? "standard" : from, served: value };
}

/** The validation problem of the field, or null: whole metres from 0 to 1000. */
export function pickupLockProblem(state: PickupLockState | null | undefined): string | null {
  if (!state || state.useStandard) return null;
  const m = state.meters;
  return Number.isInteger(m) && m >= PICKUP_LOCK.min && m <= PICKUP_LOCK.max ? null : `Set pickup circle must be whole metres from ${PICKUP_LOCK.min} to ${PICKUP_LOCK.max}.`;
}

/** What one publish sends for the setting: the key to write (or none) and whether to name it in removeKeys. */
export function pickupLockOutgoing(state: PickupLockState | null | undefined): { write: { meters: number } | null; remove: boolean } {
  if (!state) return { write: null, remove: false };
  if (state.useStandard) return { write: null, remove: true };
  if (state.source === "own" || state.meters !== state.served) return { write: { meters: state.meters }, remove: false };
  return { write: null, remove: false };
}

/**
 * The pricing document to PUT, with the setting decided here whatever the rest of the save carried over from the
 * served document (which includes the served pickupLock with its source): the key is written exactly as
 * pickupLockOutgoing says, never with `source`, and removeKeys names it for "Use country standard".
 */
export function withPickupLock(document: Record<string, unknown>, state: PickupLockState | null | undefined): { document: Record<string, unknown>; removeKeys: string[] } {
  const next = { ...document };
  delete next["pickupLock"];
  const out = pickupLockOutgoing(state);
  if (out.write) next["pickupLock"] = { ...out.write };
  return { document: next, removeKeys: out.remove ? ["pickupLock"] : [] };
}
