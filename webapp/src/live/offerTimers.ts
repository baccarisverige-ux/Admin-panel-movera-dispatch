// Offer timers and pickup-pay flags an admin send runs on (moved out of liveAdminApi.ts for Rule 25; re-exported there).

/** The first whole number of seconds above 0 (the server does the same; contract defaults assign 30 s, radar 15 s). */
function positiveSeconds(...values: unknown[]): number {
  for (const value of values) if (typeof value === "number" && Number.isFinite(value) && value >= 1) return Math.round(value);
  return 15;
}

/** The offer timers an admin send runs on, as the server picks them (dispatch/runtime.ts sendAdminOffers). */
export function offerTimers(driverDoc: unknown, dispatchDoc: unknown, radarRuleSeconds?: number): { exclusiveSeconds: number; radarSeconds: number } {
  const offers = ((driverDoc as { offers?: Record<string, unknown> } | null)?.offers ?? {}) as Record<string, unknown>;
  const dispatch = (dispatchDoc ?? {}) as { radar?: { seconds?: unknown }; exclusive?: { seconds?: unknown } };
  return {
    exclusiveSeconds: positiveSeconds(offers["assignAcceptSeconds"], offers["exclusiveSeconds"], dispatch.exclusive?.seconds, 30),
    radarSeconds: positiveSeconds(radarRuleSeconds, offers["radarSeconds"], dispatch.radar?.seconds, 15),
  };
}

/** Whether the zone's live driver document pays pickup pay on assigned / radar offers of this category (contract PickupPayOffers). */
export function pickupPayOn(driverDoc: unknown, categoryId: string): { assigned: boolean; radar: boolean } {
  const pay = ((driverDoc as { pickupPay?: unknown } | null)?.pickupPay ?? {}) as { offers?: Record<string, unknown>; byCategory?: Record<string, { enabled?: unknown; ranges?: unknown[] }> };
  const rate = pay.byCategory?.[categoryId];
  const on = Boolean(rate && rate.enabled === true && Array.isArray(rate.ranges) && rate.ranges.length > 0);
  return { assigned: on && pay.offers?.["assigned"] === true, radar: on && pay.offers?.["radar"] === true };
}
