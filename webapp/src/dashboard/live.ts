import type { DemoRecord } from "../api/seed.ts";
import { isOnline } from "../api/presence.ts";
import { zoneById } from "../markets/markets.ts";
import { along, tripRoute, type TripRoute } from "./route.ts";
import { isLiveData, liveDriverOf, liveTripOf } from "../live/realData.ts";
import { serverNow } from "../live/serverClock.ts";
import { tr } from "../i18n/index.ts";
import { oldPositionMinutes, oldPositionText } from "../config/staleFix.ts";

export type LiveState = "free" | "pickup" | "trip" | "stale" | "sos";

export const LIVE_STATES: { id: LiveState; label: string }[] = [
  { id: "free", label: "Free" },
  { id: "pickup", label: "To pickup" },
  { id: "trip", label: "On trip" },
  { id: "stale", label: "No GPS" },
  { id: "sos", label: "SOS" },
];

export type LiveDriver = {
  id: string;
  name: string;
  zoneId: string;
  zoneName: string;
  state: LiveState;
  lat: number;
  lng: number;
  lastSeenMin: number;
  vehicle: string | null;
  plate: string | null;
  tripId: string | null;
  /** Current trip geometry for drivers heading to a pickup or carrying a rider. */
  route: TripRoute | null;
  /** How far along: the approach while heading to the pickup, the trip path once on board. */
  progress: number;
  /** v0.18.218 (contract.json#staleFix.admin): whole minutes since the shown point was measured when the server marks it old, else null. */
  oldPositionMin?: number | null;
  /** v0.18.37 §61: on a trip and going offline when his trips end (no admin switch). */
  goingOffline?: boolean;
  /** v0.18.65 §86: on a trip with next-trip offers stopped on his trip sheet's radar (no admin setting). */
  nextTripsOff?: boolean;
};

/** v0.18.37 §61: the amber warning chip style (the same as an on-hold status), never the grey info chip. */
export const GOING_OFFLINE_CHIP_CLASS = "fd-chip s-on_hold";

/** The map panel's status: the one-line state + last-seen text, and the going-offline chip shown under it. */
export function panelStatus(driver: Pick<LiveDriver, "goingOffline" | "nextTripsOff">, state: string, seen: string): { line: string; chip: string | null } {
  return { line: `${state}${seen}`, chip: tripChipLabel(driver) };
}

/** v0.18.65 §86: the on-trip chip: "Going offline after trips" wins (it stops every offer), else "Next trips off". */
export function tripChipLabel(driver: Pick<LiveDriver, "goingOffline" | "nextTripsOff">): string | null {
  return goingOfflineLabel(driver) ?? (driver.nextTripsOff ? tr("Next trips off") : null);
}

/** v0.18.37 §61: the "Going offline after trips" status of an on-trip driver, or null. */
export function goingOfflineLabel(driver: Pick<LiveDriver, "goingOffline">): string | null {
  return driver.goingOffline ? tr("Going offline after trips") : null;
}

function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

export { isOnline };

const ACTIVE_TRIP = new Set(["accepted", "driver_to_pickup", "arrived", "rider_onboard", "in_trip", "approaching_dropoff"]);

/**
 * Online drivers with a simulated position. Only active drivers can be online; each queued SOS
 * flags the first online driver in its zone. `tick` advances moving drivers a little.
 */
export function liveDrivers(
  drivers: readonly DemoRecord[],
  vehicles: readonly DemoRecord[],
  trips: readonly DemoRecord[],
  incidents: readonly DemoRecord[],
  tick: number,
): LiveDriver[] {
  // An SOS sits on the exact driver it belongs to; older records without one fall back to the zone.
  const sos = incidents.filter((row) => row.status === "queued" && row.kind !== "ride_check");
  const sosDrivers = new Set(sos.filter((row) => row.driverId).map((row) => row.driverId!));
  const sosZones = new Set(sos.filter((row) => !row.driverId).map((row) => row.zoneId));
  const flagged = new Set<string>();
  if (isLiveData()) return serverDrivers(drivers, vehicles, trips, sosDrivers);
  return drivers
    .filter((driver) => isOnline(driver) && zoneById(driver.zoneId))
    .map((driver) => {
      const zone = zoneById(driver.zoneId)!;
      const seed = hash(driver.id);
      const roll = seed % 100;
      let state: LiveState = roll < 38 ? "free" : roll < 54 ? "pickup" : roll < 91 ? "trip" : "stale";
      if (sosDrivers.has(driver.id)) state = "sos";
      else if (sosZones.has(driver.zoneId) && !flagged.has(driver.zoneId) && state !== "stale") {
        flagged.add(driver.zoneId);
        state = "sos";
      }
      const spread = zone.kind === "airport" ? 0.006 : 0.014;
      const angle = ((seed % 360) * Math.PI) / 180;
      const radius = spread * (0.25 + ((seed >>> 9) % 100) / 130);
      const moving = state === "pickup" || state === "trip";
      const drift = moving ? tick * 0.035 * (seed % 2 ? 1 : -1) : 0;
      let lat = zone.center[0] + Math.sin(angle + drift) * radius;
      let lng = zone.center[1] + (Math.cos(angle + drift) * radius) / Math.cos((zone.center[0] * Math.PI) / 180);
      const withTrip = state === "pickup" || state === "trip" || state === "sos";
      const route = withTrip ? tripRoute(zone.center, seed, zone.kind === "airport") : null;
      // Drivers advance along their route a little every tick and start over when they arrive.
      const progress = route ? (0.08 + (((seed >>> 11) % 60) / 100) + tick * (state === "pickup" ? 0.012 : 0.006)) % 0.92 : 0;
      const on = route ? along(state === "pickup" ? route.approach : route.path, progress) : null;
      if (on) [lat, lng] = on.point;
      const vehicle = vehicles.find((row) => row.driverId === driver.id);
      const trip = state === "trip" || state === "pickup" || state === "sos"
        ? trips.find((row) => row.driverId === driver.id && ACTIVE_TRIP.has(row.status)) ?? trips.find((row) => row.driverId === driver.id)
        : undefined;
      return {
        id: driver.id,
        name: driver.name,
        zoneId: driver.zoneId,
        zoneName: zone.name,
        state,
        lat,
        lng,
        lastSeenMin: state === "stale" ? 6 + (seed % 25) : 0,
        vehicle: vehicle ? `${vehicle.make ?? ""} ${vehicle.model ?? ""}`.trim() || null : null,
        plate: vehicle?.plate ?? null,
        tripId: trip?.id ?? null,
        route,
        progress,
      };
    });
}

export function countStates(rows: readonly LiveDriver[]): Record<LiveState, number> {
  const counts: Record<LiveState, number> = { free: 0, pickup: 0, trip: 0, stale: 0, sos: 0 };
  for (const row of rows) counts[row.state] += 1;
  return counts;
}

const PICKUP = new Set(["accepted", "driver_to_pickup", "arrived"]);

/**
 * Live build: online drivers where the server last saw them (GET /admin/live/drivers). The state comes from the
 * server (online, on a trip and the trip's status, stale GPS); no driver is moved or placed without a position.
 */
function serverDrivers(drivers: readonly DemoRecord[], vehicles: readonly DemoRecord[], trips: readonly DemoRecord[], sosDrivers: ReadonlySet<string>): LiveDriver[] {
  return drivers.flatMap((driver): LiveDriver[] => {
    const live = liveDriverOf(driver);
    if (!live?.location || !isOnline(driver)) return [];
    const trip = live.activeTripId ? trips.find((row) => row.id === live.activeTripId) : trips.find((row) => row.driverId === driver.id && ACTIVE_TRIP.has(row.status));
    let state: LiveState = live.onlineStatus === "on_trip" ? (trip && PICKUP.has(trip.status) ? "pickup" : "trip") : "free";
    if (live.stale) state = "stale";
    if (sosDrivers.has(driver.id)) state = "sos";
    const vehicle = vehicles.find((row) => row.driverId === driver.id);
    const seen = Date.parse(live.lastFixAt ?? live.location.measuredAt);
    return [{
      id: driver.id,
      name: driver.name,
      zoneId: driver.zoneId,
      zoneName: zoneById(driver.zoneId)?.name ?? driver.zoneId,
      state,
      lat: live.location.lat,
      lng: live.location.lng,
      // LOC-7: the age by the server's clock (GET /admin/live/drivers serverTime), never the computer's.
      lastSeenMin: Number.isFinite(seen) ? Math.max(0, Math.round((serverNow() - seen) / 60_000)) : 0,
      vehicle: vehicle ? `${vehicle.make ?? ""} ${vehicle.model ?? ""}`.trim() || null : null,
      plate: vehicle?.plate ?? null,
      tripId: live.activeTripId ?? trip?.id ?? null,
      // route-eta-2026-12-01 (owner "the ADMIN panel too"): the trip's server road lines when the trip read carried them
      // (GET /admin/trips/{id}); never a straight line (no road line: no route).
      route: roadRouteOf(trip),
      progress: 0,
      oldPositionMin: oldPositionMinutes(live),
      goingOffline: live.onlineStatus === "on_trip" && live.offlineAfterTrip === true,
      nextTripsOff: live.onlineStatus === "on_trip" && live.nextTripsOff === true,
    }];
  });
}

/** route-eta-2026-12-01: a dashboard route from the server's road lines only (more than 2 points), else null. */
export function roadRouteOf(trip: DemoRecord | undefined): TripRoute | null {
  const facts = trip ? liveTripOf(trip) : null;
  const path = facts?.routeLine ?? [];
  if (!facts || path.length <= 2) return null;
  const leg = facts.legLine;
  const approach = leg && leg.target === "pickup" && leg.points.length > 2 ? leg.points : [];
  return { pickup: [facts.pickup.lat, facts.pickup.lng], dropoff: [facts.dropoff.lat, facts.dropoff.lng], path, approach };
}

/**
 * v0.18.218 (contract.json#staleFix.admin): what follows the state on the driver panel. A phone that keeps sending its
 * last position is "live" by the received time, so the old position is said first: " · Old position · measured X min ago".
 */
export function seenText(driver: Pick<LiveDriver, "lastSeenMin" | "oldPositionMin"> & { state?: LiveState }): string {
  // v0.18.220 (contract.json#silentWhileOnline.liveMap): the server marks a driver stale after about 35 s of silence, so
  // a stale driver can be under a minute old: never " · live" beside "stale".
  if (driver.state === "stale" && !driver.lastSeenMin) return tr(" · no position for under a minute");
  const old = oldPositionText(driver.oldPositionMin);
  if (old) return ` · ${old}`;
  return driver.lastSeenMin ? tr(" · last GPS {0} min ago", [driver.lastSeenMin]) : tr(" · live");
}
