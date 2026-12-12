import type { FixtureResult } from "./fixtures.ts";

/** Results tab: reached, rides, discount paid by Movera, budget left, Home card views and taps (all designs). */
export type ResultsRow = { id: string; name: string; reached: number; rides: number; discountPaidMinor: number; budgetLeftMinor: number; views: number; taps: number };

export function resultsRows(results: readonly FixtureResult[]): ResultsRow[] {
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    reached: r.reached,
    rides: r.rides,
    discountPaidMinor: r.discountPaidMinor,
    budgetLeftMinor: Math.max(0, r.totalBudgetMinor - r.discountPaidMinor - r.heldMinor),
    views: r.designs.reduce((sum, d) => sum + d.views, 0),
    taps: r.designs.reduce((sum, d) => sum + d.taps, 0),
  }));
}
