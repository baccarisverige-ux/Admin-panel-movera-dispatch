import { tr } from "../i18n/index.ts";

/**
 * The payout pause the server sets itself when a driver leaves a fleet, or is removed from it, with money earned there
 * (server src/payments/companyStop.ts holdLeavingMember). Only that exact reason is said in our words. An admin's own
 * reason, or two reasons the server joined with " · ", is shown as it was sent.
 */
const TAIL = " with money earned there";
const FLEET_LEFT = /^left company (.+) with money earned there$/;

export function payoutHoldReason(reason: string): string {
  const fleet = FLEET_LEFT.exec(reason)?.[1];
  return fleet && !fleet.includes(TAIL) ? tr("No longer in fleet {0}, with money earned there", [fleet]) : reason;
}

/** The fleet whose money waits, also when the reason was joined to an older one; null = no fleet money. */
export function leftFleetOf(reason: string | undefined): string | null {
  return /(?:^| · )left company (.+?) with money earned there(?: · |$)/.exec(reason ?? "")?.[1] ?? null;
}

/** Said in the Release dialog when fleet money is waiting; null = nothing to say. */
export function releaseWarning(reason: string): string | null {
  return leftFleetOf(reason) === null ? null : tr("Releasing sends the driver's own money. Money earned in the fleet stays the fleet's: a payout that holds both waits as a whole.");
}

/** The other way, step by step (server #444: Create payout ends at the moment the driver left); undefined = no fleet money. */
export function payFleetSteps(reason: string): { title: string; lines: string[] } | undefined {
  if (leftFleetOf(reason) === null) return undefined;
  return { title: tr("To pay the fleet instead:"), lines: [
    tr('Press "Create payout" for this driver, so that the money not yet in a payout becomes one. It stops at the moment the driver left.'),
    tr("Pay the fleet outside Movera."),
    tr('Close those payouts with "Mark as paid" and a reason.'),
    tr("Release the pause. What the driver earned after leaving stays the driver's and is paid by the normal payout."),
  ] };
}
