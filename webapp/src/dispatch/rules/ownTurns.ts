import type { ZoneDispatch } from "./model.ts";

/**
 * The turns (contract working name NEXT, contract.json#ownTurns.setting / adminSwitch): per zone,
 * DispatchDocument.ownTurns { on }. Missing = on; only { on: false } switches it off. The panel publishes the field only
 * once the admin changed it. Whether turns really come depends on the server's route server address too; the price,
 * the times and the rider's line never change with it.
 */
export const OWN_TURNS_TITLE = "Directions for the driver";
export const OWN_TURNS_HELP = "Turn right, turn left, roundabouts, in the driver app. Off: only the line on the map, no turns. The price does not change.";

/** What the zone uses now: on unless the zone says { on: false }. */
export function ownTurnsOf(zone: Pick<ZoneDispatch, "ownTurns">): boolean {
  return zone.ownTurns?.on !== false;
}

/** The document's value, or undefined (not set: on). */
export function ownTurnsFromDoc(doc: unknown): ZoneDispatch["ownTurns"] {
  const raw = (doc as { ownTurns?: { on?: unknown } } | null)?.ownTurns;
  return typeof raw === "object" && raw !== null && typeof raw.on === "boolean" ? { on: raw.on } : undefined;
}
