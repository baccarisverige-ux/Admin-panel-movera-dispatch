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

/** Said in the Release dialog when fleet money is waiting (also when the reason was joined to an older one); else null. */
export function releaseWarning(reason: string): string | null {
  return /(^| · )left company .+ with money earned there( · |$)/.test(reason) ? tr("Releasing sends ALL waiting money to the driver, also the part earned in the fleet.") : null;
}
