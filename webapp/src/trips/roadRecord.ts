import type { DemoRecord } from "../api/seed.ts";
import { liveTripOf } from "../live/realData.ts";

/**
 * Review round 3 (route-eta-2026-12-01): list rows never carry the trip's road lines; a live map (Trips quick look,
 * Safety case) reads the trip by id (GET /admin/trips/{tripId}) and draws its routePolyline / legRoute. Until the read
 * answers, or in the demo, the list record as before (no straight line either way: routeOf draws road lines only).
 */
export function withRoadRecord(trip: DemoRecord | null | undefined, read: DemoRecord | null | undefined): DemoRecord | null | undefined {
  if (!trip) return trip;
  const facts = read ? liveTripOf(read) : null;
  return facts ? ({ ...trip, liveTrip: facts } as DemoRecord) : trip;
}

