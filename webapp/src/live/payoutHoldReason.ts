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

/** Said in the Release dialog when fleet money is waiting; [] = nothing to say. */
export function releaseWarnings(reason: string): string[] {
  return leftFleetOf(reason) === null ? [] : [
    tr("Releasing sends ALL waiting money to the driver, also the part earned in the fleet."),
    tr('To pay the fleet instead: first press "Create payout" for this driver, so that the money not yet in a payout becomes one (it also takes what the driver earned after leaving). Pay the fleet outside Movera. Close those payouts with "Mark as paid" and a reason. Then release the pause for the rest.'),
  ];
}
