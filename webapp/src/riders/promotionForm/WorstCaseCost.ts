import type { PromotionDraft } from "./model.ts";
import type { FixtureGroup } from "./fixtures.ts";

/**
 * Review step: the most Movera can pay (P4: Movera pays, the driver earns the full price). Reach x rides per rider x
 * max per ride, lowered by max riders and the voucher's uses in total, then capped by the total budget. Everyone has
 * no known reach: the budget is the worst case (and is required, P7).
 */
export type WorstCase = { reach: number | null; rides: number | null; uncappedMinor: number | null; worstMinor: number | null; cappedByBudget: boolean };

export function reachOf(draft: PromotionDraft, groups: readonly FixtureGroup[]): number | null {
  let reach: number | null = null;
  if (draft.who.kind === "group") {
    const groupId = draft.who.groupId;
    reach = groups.find((g) => g.id === groupId)?.riders ?? null;
  } else if (draft.who.kind === "picked") reach = draft.who.riderIds.length;
  if (draft.limits.maxRiders !== null) reach = reach === null ? draft.limits.maxRiders : Math.min(reach, draft.limits.maxRiders);
  return reach;
}

export function worstCaseCost(draft: PromotionDraft, groups: readonly FixtureGroup[]): WorstCase {
  const reach = reachOf(draft, groups);
  const perRide = draft.discount.maxPerRideMinor;
  const budget = draft.limits.totalBudgetMinor;
  let rides = reach !== null && draft.limits.ridesPerRider !== null ? reach * draft.limits.ridesPerRider : null;
  if (draft.code.type !== "none") rides = rides === null ? draft.code.total : Math.min(rides, draft.code.total);
  const uncapped = rides !== null && perRide !== null ? rides * perRide : null;
  if (uncapped === null) return { reach, rides, uncappedMinor: null, worstMinor: budget, cappedByBudget: budget !== null };
  if (budget !== null && budget < uncapped) return { reach, rides, uncappedMinor: uncapped, worstMinor: budget, cappedByBudget: true };
  return { reach, rides, uncappedMinor: uncapped, worstMinor: uncapped, cappedByBudget: false };
}
