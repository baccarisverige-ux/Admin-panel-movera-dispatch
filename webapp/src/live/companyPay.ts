import type { LiveMoney } from "./types";

/**
 * L-COMPANY-PAY release 1, admin half (contracts 0.18.254, D's text: companyPay.payee, companyPayout, admin, leftDriver;
 * leading 07:02). Payout.payee is optional: absent (an older server) = kind driver, the driver's own payout. A company
 * payout shows "Company: <name>" and its memberLines (release 1: one row, the member); a left driver's company payout is
 * closed only as paid outside to the company (Mark as paid with a reason; the server audits the company, sends no notice).
 * No sending switch here (companyPay.sending: never in the admin app).
 */
export type PayoutPayee = { kind: "driver"; name: string } | { kind: "company"; fleetId?: string; name: string };
export type MemberLine = { driverId: string; driverName?: string; amount: LiveMoney; tripCount: number };
type PayoutLike = { payoutId?: string; driverId: string; driverName?: string; status: string; payee?: unknown };
type DriverLike = { driverId: string; fleet?: { fleetId?: string; status?: string } | null };

export function payeeOf(payout: PayoutLike): PayoutPayee {
  const payee = payout.payee as { kind?: unknown; fleetId?: unknown; name?: unknown } | undefined | null;
  if (payee && payee.kind === "company" && typeof payee.name === "string" && payee.name) {
    return typeof payee.fleetId === "string" ? { kind: "company", fleetId: payee.fleetId, name: payee.name } : { kind: "company", name: payee.name };
  }
  return { kind: "driver", name: payout.driverName ?? payout.driverId };
}

/** The member lines of a company payout (contract: memberLines [{ driverId, driverName, amount, tripCount }]); [] otherwise. */
export function memberLinesOf(payout: PayoutLike & { memberLines?: unknown }): MemberLine[] {
  if (payeeOf(payout).kind !== "company" || !Array.isArray(payout.memberLines)) return [];
  return (payout.memberLines as MemberLine[]).filter((line) => line && typeof line.driverId === "string" && line.amount && typeof line.amount.amountMinor === "number");
}

/**
 * leftDriver: the company's name when this unpaid company payout's driver is no longer an approved member of that company
 * (then Mark as paid needs a reason); null otherwise, and when the driver is unknown (the server's reason_required asks).
 */
export function companyLeft(payout: PayoutLike, driver: DriverLike | undefined): string | null {
  const payee = payeeOf(payout);
  if (payee.kind !== "company" || payout.status === "paid" || !driver) return null;
  const fleet = driver.fleet;
  const still = Boolean(fleet && fleet.status === "approved" && (payee.fleetId === undefined || fleet.fleetId === payee.fleetId));
  return still ? null : payee.name;
}
