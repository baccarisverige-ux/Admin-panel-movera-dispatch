import { useSyncExternalStore } from "react";

/**
 * The failed zone read of a live session, with a retry (null while it is fine or loading). `empty`: no list was read
 * before it failed, so the panel knows no zone. Its own small file: the page frame reads it before any page is loaded.
 */
export type ZonesFailure = { error: unknown; retry: () => void; empty: boolean };

let failure: ZonesFailure | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => failure;

export function setZonesFailure(next: ZonesFailure | null): void {
  failure = next;
  listeners.forEach((listener) => listener());
}

export function useLiveZonesFailure(): ZonesFailure | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Pages that read no zone (or, for Zones, show the failure themselves; Alerts and Support show what the server sent, whatever its zone): they open without the zone list. */
const WITHOUT_ZONE_LIST: ReadonlySet<string> = new Set(["zones", "alerts", "support", "waitlist", "errors", "audit", "system", "gates", "design", "cleaning-claims", "deleted-accounts"]);

/** Whether a page would read as empty because the zones could not be read. */
export function pageNeedsZones(pageId: string): boolean {
  return !WITHOUT_ZONE_LIST.has(pageId);
}
