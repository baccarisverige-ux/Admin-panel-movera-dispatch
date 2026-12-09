/**
 * v0.18.209 (contract.json#moveraCredit; Lane B job 1 step A-3, Rules plan/LANE-B-JOB1-STEPS-S2.md; approved mockup
 * plan/mockups/lane-b-admin-ledger.png): the pay-in-car Movera credit, admin side. Pure parts, so node --test covers them:
 *  - the ONE setting money.moveraCredit.enabled (CountryRules.moveraCredit.enabled of the country standard, default OFF;
 *    owner rule 2026-12-09: saved per country document via the admin's top country selector, never a country list inside);
 *  - the Earnings ledger rows (a trip's full price, cash collected, Movera credit, what the driver earns) and the
 *    week's balance from the payout's own lines. Every amount is the server's; nothing new is worked out here except
 *    the cash in the car, which the contract defines as total − credit − wallet part (moveraCredit.cashDue).
 */
import contract from "../../../contracts/contract.json" with { type: "json" };
import type { Doc } from "./configDocs.ts";
import type { LiveMoney } from "./types.ts";

const C = contract as unknown as { moveraCredit: { switch: { key: string } }; configDefaults: { moveraCredit: { enabled: boolean } } };

/** The settings key (contract.json#moveraCredit.switch.key). */
export const MOVERA_CREDIT_KEY = C.moveraCredit.switch.key;
const DEFAULT_ON = C.configDefaults.moveraCredit.enabled;

/** Is the credit on in this country document? Anything but a real `true` is OFF (the contract default). */
export function moveraCreditOn(doc: Doc | null | undefined): boolean {
  const block = doc?.["moveraCredit"] as { enabled?: unknown } | undefined;
  return typeof block?.enabled === "boolean" ? block.enabled : DEFAULT_ON;
}

/** The country document with only the switch changed; every other key stays as stored. */
export function withMoveraCredit(doc: Doc, enabled: boolean): Doc {
  return { ...doc, moveraCredit: { enabled } };
}

/* ---------------------------------------------------------------- the ledger */

/** The TripProjection fields the ledger reads (GET /admin/trips). */
export type LedgerTrip = {
  tripId: string;
  paymentMethod: string;
  fare: LiveMoney;
  driverEarnings?: LiveMoney;
  walletApplied?: LiveMoney;
  moveraCredit?: LiveMoney;
  moveraCreditReversed?: boolean;
  driverId?: string;
  driver?: { driverId: string; firstName: string };
  createdAt?: string;
};

export type LedgerRow = { tripId: string; driverName: string; fullPrice: LiveMoney; cashCollected: LiveMoney; moveraCredit: LiveMoney; driverEarns: LiveMoney | null; payInCar: boolean; reversed: boolean };

/**
 * One trip of the ledger. Full price = the fare the driver earns on (the credit line is outside the total); cash in the
 * car = total − credit − wallet part on a pay-in-car trip (contract moveraCredit.cashDue), 0 otherwise. A reversal
 * never changes the cash already taken in the car; the row says it was reversed.
 */
export function ledgerRowOf(trip: LedgerTrip): LedgerRow {
  const currency = trip.fare.currency;
  const payInCar = trip.paymentMethod === "cash";
  const credit = payInCar ? Math.max(0, trip.moveraCredit?.amountMinor ?? 0) : 0;
  const wallet = trip.walletApplied?.amountMinor ?? 0;
  const cash = payInCar ? Math.max(0, trip.fare.amountMinor - credit - wallet) : 0;
  return {
    tripId: trip.tripId,
    driverName: trip.driver?.firstName ?? trip.driverId ?? "—",
    fullPrice: trip.fare,
    cashCollected: { amountMinor: cash, currency },
    moveraCredit: { amountMinor: credit, currency },
    driverEarns: trip.driverEarnings ?? null,
    payInCar,
    reversed: trip.moveraCreditReversed === true,
  };
}

/** The payout fields the balance reads. */
export type BalancePayout = { amount: LiveMoney; status: string; paidAt?: string; lines: { code: string; amount: LiveMoney; count?: number }[] };
export type WeeklyBalance = { collectedInCar: LiveMoney; moveraCredit: LiveMoney; payout: LiveMoney; paid: boolean };

/** The week's balance: the payout's own lines cash_collected (shown as kept by the driver) and movera_credit, and its amount. */
export function weeklyBalanceOf(payout: BalancePayout): WeeklyBalance {
  const currency = payout.amount.currency;
  const line = (code: string) => payout.lines.filter((one) => one.code === code).reduce((sum, one) => sum + one.amount.amountMinor, 0);
  return {
    collectedInCar: { amountMinor: Math.abs(line("cash_collected")), currency },
    moveraCredit: { amountMinor: line("movera_credit"), currency },
    payout: payout.amount,
    paid: payout.status === "paid",
  };
}

/** GET /admin/trips of one driver in the payout's period (one page of 100, the server's order). */
export function ledgerTripsPath(payout: { driverId: string; periodStart: string; periodEnd: string }): string {
  const query = new URLSearchParams({ driverId: payout.driverId, from: payout.periodStart, to: payout.periodEnd, limit: "100" });
  return `/admin/trips?${query.toString()}`;
}
