/**
 * Fable round 4 (route-eta-2026-12-01): where the Safety ride-check map puts the car. Live data: where the driver
 * really is (where.driver, else the rider), never a made-up fraction of the route. Demo only: a point along the route
 * that fits the check (far / crash / other), and a small nudge off it for "off the route".
 */
export type Point = [number, number];

export function rideCheckCarAt(input: { live: boolean; path: readonly Point[] | null; trigger: string | undefined; driver: Point | null | undefined; rider: Point | null }): Point | null {
  const { live, path, trigger, driver, rider } = input;
  // Fable round 5: live with no driver position: no car at all (never on the rider's position).
  if (live) return driver ?? null;
  if (!path || path.length === 0) return driver ?? rider;
  const at = path[Math.round((path.length - 1) * (trigger === "far" ? 0.94 : trigger === "crash" ? 0.45 : 0.58))]!;
  return trigger === "route" ? [at[0] + 0.006, at[1] + 0.009] : at;
}
