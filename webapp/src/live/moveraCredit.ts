/**
 * v0.18.209 (contract.json#moveraCredit; Lane B job 1 step A-3, Rules plan/LANE-B-JOB1-STEPS-S2.md; approved mockup
 * plan/mockups/lane-b-admin-ledger.png): the pay-in-car Movera credit, admin side. Pure parts, so node --test covers them:
 *  - the ONE setting money.moveraCredit.enabled (CountryRules.moveraCredit.enabled of the country standard, default OFF;
 *    owner rule 2026-12-09: saved per country document via the admin's top country selector, never a country list inside);
 *  - the Earnings ledger rows (a trip's full price, cash collected, Movera credit, what the driver earns) and the
 *    week's balance from the payout's own lines. Every amount is the server's, the cash in the car too (row 807);
 *    total − credit − wallet part (moveraCredit.cashDue) only when the server's trip end is missing.
 */
import contract from "../../../contracts/contract.json" with { type: "json" };
import type { Doc } from "./configDocs.ts";
import type { LiveMoney } from "./types.ts";
import { parseMinor } from "./format.ts";
import { readNumber } from "../pricing/numberInput.ts";
import { CURRENCIES, isCurrency } from "../domain/money.ts";

type CapRange = { minMinor: number; maxMinor: number };
type Words = Record<"sv" | "en" | "fr", string>;
const C = contract as unknown as {
  moveraCredit: {
    switch: { key: string };
    weeklyCap: { defaults: Record<string, LiveMoney>; ranges: Record<string, CapRange> };
    pairs: { default: number; min: number; max: number };
    texts: { line: Words; ledgerLine: Words; promotionCost: Words };
  };
  configDefaults: { moveraCredit: { enabled: boolean } };
};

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
  return { ...doc, moveraCredit: { ...blockOf(doc), enabled } };
}

/** The stored moveraCredit block ({} when the document has none): the weekly cap and the pair threshold live beside the switch. */
function blockOf(doc: Doc | null | undefined): Record<string, unknown> {
  const block = doc?.["moveraCredit"];
  return block && typeof block === "object" && !Array.isArray(block) ? { ...(block as Record<string, unknown>) } : {};
}

/* ---------------------------------------------------------------- the weekly cap and the pair threshold (owner D6) */

/**
 * v0.18.209 (contract.json#moveraCredit.weeklyCap, owner-confirmed 2026-12-11): CountryRules.moveraCredit.weeklyCapPerDriver,
 * the most Movera pays for one driver's trips in one payout week (Money in the country currency; null = no cap; 0 = no
 * Movera promotion at all), and pairTripsPerWeek (contract.json#moveraCredit.pairs). Defaults and ranges are the
 * contract's, read from the contract copy: nothing is typed in here.
 */
export const CREDIT_CAP_KEY = "money.moveraCredit.weeklyCapPerDriver";
export const PAIR_TRIPS_KEY = "money.moveraCredit.pairTripsPerWeek";
export const PAIR_TRIPS = { default: C.moveraCredit.pairs.default, min: C.moveraCredit.pairs.min, max: C.moveraCredit.pairs.max } as const;

/** The contract's default cap of a country (SE 1 000 kr, FR 100 €, TN 100 DT); null for a country the contract does not list. */
export function creditCapDefault(country: string): LiveMoney | null {
  const found = C.moveraCredit.weeklyCap.defaults[country];
  return found ? { amountMinor: found.amountMinor, currency: found.currency } : null;
}

/** The contract's allowed cap of a country in minor units (0 to 10 × the default); null for a country it does not list. */
export function creditCapRange(country: string): CapRange | null {
  const found = C.moveraCredit.weeklyCap.ranges[country];
  return found ? { minMinor: found.minMinor, maxMinor: found.maxMinor } : null;
}

export type CapProblem = "not_a_number" | "wrong_currency" | "out_of_range" | "country_not_listed";

/** What is wrong with a cap for this country, or null when the server takes it (null = no cap is always fine). */
export function capProblem(country: string, cap: LiveMoney | null): CapProblem | null {
  if (cap === null) return null;
  const range = creditCapRange(country);
  const standard = creditCapDefault(country);
  if (!range || !standard) return "country_not_listed";
  if (cap.currency !== standard.currency) return "wrong_currency";
  if (!Number.isInteger(cap.amountMinor)) return "not_a_number";
  if (cap.amountMinor < range.minMinor || cap.amountMinor > range.maxMinor) return "out_of_range";
  return null;
}

/**
 * The cap the server applies for this country document: a stored null is "no cap"; a stored Money inside the range in
 * the country's currency is itself; nothing stored, or a stored value the contract refuses, reads as the default
 * (weeklyCap.defaultsNote "a stored value out of range reads as the default").
 */
export function creditCapOf(doc: Doc | null | undefined, country: string): LiveMoney | null {
  const block = blockOf(doc);
  if (Object.hasOwn(block, "weeklyCapPerDriver")) {
    const stored = block["weeklyCapPerDriver"] as { amountMinor?: unknown; currency?: unknown } | null;
    if (stored === null) return null;
    if (stored && typeof stored.amountMinor === "number" && typeof stored.currency === "string") {
      const cap = { amountMinor: stored.amountMinor, currency: stored.currency };
      if (capProblem(country, cap) === null) return cap;
    }
  }
  return creditCapDefault(country);
}

/** What is wrong with a pair threshold, or null (a whole number from pairs.min to pairs.max). */
export function pairTripsProblem(value: number): "out_of_range" | null {
  return Number.isInteger(value) && value >= PAIR_TRIPS.min && value <= PAIR_TRIPS.max ? null : "out_of_range";
}

/** The pair threshold of this country document; nothing stored, or a stored value out of range, reads as the default (5). */
export function pairTripsOf(doc: Doc | null | undefined): number {
  const stored = blockOf(doc)["pairTripsPerWeek"];
  return typeof stored === "number" && pairTripsProblem(stored) === null ? stored : PAIR_TRIPS.default;
}

export type CreditLimitsChange = { weeklyCapPerDriver?: LiveMoney | null; pairTripsPerWeek?: number };

/**
 * The country document with only the edited limits changed. A limit the admin did not edit is not written (it keeps
 * reading as the contract default); the switch keeps its stored value (OFF when the document has none: `enabled` is
 * required in the block); every other key of the document stays as stored.
 */
export function withCreditLimits(doc: Doc, change: CreditLimitsChange): Doc {
  const block: Record<string, unknown> = { ...blockOf(doc), enabled: moveraCreditOn(doc) };
  if (change.weeklyCapPerDriver !== undefined) block["weeklyCapPerDriver"] = change.weeklyCapPerDriver;
  if (change.pairTripsPerWeek !== undefined) block["pairTripsPerWeek"] = change.pairTripsPerWeek;
  return { ...doc, moveraCredit: block };
}

/** What the admin sees and types in Payouts › Movera discount credit › Weekly limit. */
export type LimitsForm = { noCap: boolean; capText: string; pairText: string };

/** 100000 öre → "1000", 9950 cents → "99.50", 100000 millimes → "100": the amount as the admin types it. */
export function capMajorText(cap: LiveMoney): string {
  const exponent = isCurrency(cap.currency) ? CURRENCIES[cap.currency].exponent : 2;
  const text = (cap.amountMinor / 10 ** exponent).toFixed(exponent);
  return /\.0+$/.test(text) ? text.replace(/\.0+$/, "") : text;
}

/** The form as stored (the contract defaults when nothing is stored). */
export function limitsFormOf(doc: Doc | null | undefined, country: string): LimitsForm {
  const cap = creditCapOf(doc, country);
  const shown = cap ?? creditCapDefault(country);
  return { noCap: cap === null && creditCapDefault(country) !== null, capText: shown ? capMajorText(shown) : "", pairText: String(pairTripsOf(doc)) };
}

export type LimitsCheck = { capProblem: CapProblem | null; pairProblem: "out_of_range" | null; change: CreditLimitsChange; changed: boolean; ok: boolean };

/**
 * The typed form against the contract, BEFORE anything is sent: a cap that is not an amount, is outside the country's
 * range or would be in another currency than the country's is refused here (the server would answer 400
 * invalid_credit_cap). `change` holds only what differs from the stored document.
 */
export function limitsCheck(doc: Doc | null | undefined, country: string, form: LimitsForm): LimitsCheck {
  const standard = creditCapDefault(country);
  const docCurrency = typeof doc?.["currency"] === "string" ? (doc["currency"] as string) : null;
  let cap: LiveMoney | null = null;
  let problem: CapProblem | null = null;
  if (!form.noCap) {
    if (!standard) problem = "country_not_listed";
    else if (docCurrency && docCurrency !== standard.currency) problem = "wrong_currency";
    else {
      const minor = parseMinor(form.capText, standard.currency);
      if (minor === null) problem = "not_a_number";
      else {
        cap = { amountMinor: minor, currency: standard.currency };
        problem = capProblem(country, cap);
      }
    }
  }
  const pairs = readNumber(form.pairText, 0);
  const pairProblem = pairTripsProblem(pairs);
  const change: CreditLimitsChange = {};
  if (!problem) {
    const saved = creditCapOf(doc, country);
    if ((saved === null) !== (cap === null) || (saved && cap && saved.amountMinor !== cap.amountMinor)) change.weeklyCapPerDriver = cap;
  }
  if (!pairProblem && pairs !== pairTripsOf(doc)) change.pairTripsPerWeek = pairs;
  const changed = Object.keys(change).length > 0;
  return { capProblem: problem, pairProblem, change, changed, ok: !problem && !pairProblem };
}

/* ---------------------------------------------------------------- the tax labels (contract.json#moveraCredit.labels) */

/**
 * v0.18.209 tax labels (research 2026-12-11): the driver's VAT base and the commission are on the FULL fare, so Movera's
 * part is labelled as a promotion paid by Movera on behalf of the rider, part of the fare. The English texts are the
 * contract's own (texts.line, texts.ledgerLine, texts.promotionCost); the dictionaries carry the contract's sv and fr.
 */
export const CREDIT_LINE_TEXT = C.moveraCredit.texts.line.en;
export const CREDIT_COST_TEXT = C.moveraCredit.texts.promotionCost.en;
/** texts.ledgerLine with the panel's {0} in place of the contract's {trip}. */
export const CREDIT_LEDGER_TEXT = C.moveraCredit.texts.ledgerLine.en.replace("{trip}", "{0}");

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
  /** Row 807: the server's trip end (admin view); the cash he holds = owedToMovera + driverTotal. */
  finish?: { total?: LiveMoney; cashToCollect?: LiveMoney; driverTotal?: LiveMoney; owedToMovera?: LiveMoney } | null;
  tip?: { amount?: LiveMoney; method?: string } | null;
  driverId?: string;
  driver?: { driverId: string; firstName: string };
  createdAt?: string;
};

export type LedgerRow = { tripId: string; driverName: string; fullPrice: LiveMoney; cashCollected: LiveMoney; moveraCredit: LiveMoney; driverEarns: LiveMoney | null; payInCar: boolean; reversed: boolean };

/**
 * One trip of the ledger. Full price = the fare the driver earns on (the credit line is outside the total); cash in the
 * car = the server's number on a pay-in-car trip, 0 otherwise. A reversal never changes the cash already taken in the
 * car; the row says it was reversed.
 * Row 807: the server's number is the cash the driver took (trips.cash_collected_minor). The admin trip view gives it as
 * finish.owedToMovera + finish.driverTotal (the cash he holds) less a cash tip. Without those (trip not ended, older
 * server) the row keeps total − credit − wallet part (contract moveraCredit.cashDue).
 */
function serverCash(trip: LedgerTrip): number | null {
  const owed = trip.finish?.owedToMovera;
  const driverTotal = trip.finish?.driverTotal;
  if (!owed || !driverTotal) return null;
  const cashTip = trip.tip?.method === "cash" ? (trip.tip.amount?.amountMinor ?? 0) : 0;
  return Math.max(0, owed.amountMinor + driverTotal.amountMinor - cashTip);
}

export function ledgerRowOf(trip: LedgerTrip): LedgerRow {
  const currency = trip.fare.currency;
  const payInCar = trip.paymentMethod === "cash";
  const credit = payInCar ? Math.max(0, trip.moveraCredit?.amountMinor ?? 0) : 0;
  const wallet = trip.walletApplied?.amountMinor ?? 0;
  const cash = payInCar ? (serverCash(trip) ?? Math.max(0, trip.fare.amountMinor - credit - wallet)) : 0;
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

/**
 * Owner 2026-12-11 (payout amounts stay as they are): on a payout with a movera_credit line, cash_collected reads the FULL
 * fare (the rider's cash + Movera's part) and movera_credit is its own plus line; the two net to the cash the driver
 * really took (fare 200, promotion 40, driver pay 160 → trips 160, cash collected −200, Movera promotion +40, amount 0).
 * The helper is shown under the payout's lines ONLY when the payout has that line: without one nothing changes.
 */
export const CREDIT_LINES_HELP = "Cash collected counts the full fare: the rider's cash plus the Movera promotion. The Movera promotion line gives that part back, so the two together are the cash the driver really took.";
export function hasCreditLine(lines: readonly { code: string }[] | null | undefined): boolean {
  return (lines ?? []).some((line) => line.code === "movera_credit");
}
