import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { currentLanguage, subscribeLanguage, tr } from "../i18n";
import { setLiveMarketZones } from "../markets/markets";
import { zoneStore } from "../zones/bookStore";
import { marketZoneOf, marketZoneOfName, shapeOfServerZone, type ServerZone, type ZoneName } from "../zones/live";
import { ApiError } from "../api/httpClient";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { setZonesFailure, useLiveZonesFailure } from "./zonesFailure";

export { useLiveZonesFailure } from "./zonesFailure";

/**
 * Contract v0.11.0 §21 (owner 2026-10-28, decision #9): in a live build GET /admin/zones is the zone list of every
 * screen — the top bar's country and zone picker, the Zones page, the zone page and the map. Never the panel's
 * built-in list: until it answers the list is empty, and a failed read shows the error with Try again.
 *
 * Owner 2026-12-25 ("Yes, only the names"): an admin whose role may not read the zones (403) reads the id, the names and
 * the country of their own zones (GET /admin/zones/names). They fill the country and zone picker, the filter of every
 * list, and the name, time and currency of a record; the full list (useLiveZoneList) stays empty for them.
 */
export const LIVE_ZONES_KEY = ["live", "zones"] as const;

let list: ServerZone[] | null = null;
/** The names-only list was read: the screens may open although `list` is null. */
let namesRead = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => list;

/** The server's zones (null until loaded). */
export function useLiveZoneList(): ServerZone[] | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

const namesSnapshot = () => namesRead;

export function liveZoneById(zoneId: string): ServerZone | undefined {
  return list?.find((zone) => zone.zoneId === zoneId);
}

function applyNames(zones: ZoneName[]) {
  list = null;
  namesRead = true;
  setLiveMarketZones(zones.map((zone) => marketZoneOfName(zone, currentLanguage())));
  listeners.forEach((listener) => listener());
}

function apply(zones: ServerZone[] | null) {
  list = zones;
  namesRead = false;
  const language = currentLanguage();
  setLiveMarketZones(zones ? zones.map((zone) => marketZoneOf(zone, language)) : null);
  if (zones) zoneStore.loadLive(zones.map((zone) => shapeOfServerZone(zone, language)));
  listeners.forEach((listener) => listener());
}

type ZonesRead = { zones: ServerZone[] } | { names: ZoneName[] };

/** The zones, or their names only when the role may not read them. Any other failure stays a failure. */
async function readZones(json: <T>(path: string) => Promise<T>): Promise<ZonesRead> {
  try {
    return { zones: (await json<{ zones: ServerZone[] }>("/admin/zones")).zones ?? [] };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 403) throw error;
    return { names: (await json<{ zones: ZoneName[] }>("/admin/zones/names")).zones ?? [] };
  }
}

export function LiveZonesSync() {
  const live = useLiveSessionMaybe();
  const signedIn = Boolean(live?.admin);
  const language = useSyncExternalStore(subscribeLanguage, currentLanguage, currentLanguage);
  const query = useQuery({
    queryKey: LIVE_ZONES_KEY,
    enabled: signedIn,
    retry: false,
    queryFn: () => readZones((path) => live!.client.json(path)),
  });
  const data = query.data;
  const error = query.isError ? query.error : null;
  const refetch = query.refetch;
  const known = Boolean(data);
  useEffect(() => {
    setZonesFailure(signedIn && error ? { error, retry: () => void refetch(), empty: !known } : null);
  }, [signedIn, error, refetch, known]);
  // Signed in but not loaded yet (or failed): no zones at all, never the built-in seeds.
  useEffect(() => {
    if (signedIn && !data) {
      setLiveMarketZones([]);
      zoneStore.loadLive([]);
    }
  }, [signedIn, data]);
  useEffect(() => {
    if (!signedIn || !data) return;
    if ("names" in data) applyNames(data.names);
    else apply(data.zones);
  }, [signedIn, data, language]);
  useEffect(() => {
    if (!signedIn && (list || namesRead)) apply(null);
  }, [signedIn]);
  return null;
}

/**
 * The screens wait for the zone list (or its failure) after sign-in, so every page reads the server's zones from its
 * first render (pages that load per zone once, such as Pricing, would otherwise read an empty list).
 */
export function LiveZonesGate({ children }: { children: ReactNode }) {
  const live = useLiveSessionMaybe();
  const zones = useLiveZoneList();
  const named = useSyncExternalStore(subscribe, namesSnapshot, namesSnapshot);
  const failed = useLiveZonesFailure();
  if (live?.admin && zones === null && !named && !failed) return <p className="state-line">{tr("Loading.")}</p>;
  return <>{children}</>;
}
