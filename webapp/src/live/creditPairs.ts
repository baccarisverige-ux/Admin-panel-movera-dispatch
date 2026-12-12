/**
 * v0.18.209 owner D6 (contract.json#moveraCredit.pairs): Finance › Rider–driver pairs, the pure parts (node --test).
 * GET /admin/finance/credit-pairs?country=XX[&from&to][&minTrips][&cursor&limit] (finance.read) answers CreditPairPage:
 * every rider-driver pair with at least `threshold` completed trips together in one payout week of the period, most trips
 * first. Account ids, counts and Money only: no name, phone or position. The report only shows; it never blocks a trip.
 * Default period: the last 4 payout weeks (the server's, when no dates are sent); at most 26 weeks (400 invalid_period).
 */
import contract from "../../../contracts/contract.json" with { type: "json" };
import type { LiveMoney } from "./types.ts";

const PAIRS = (contract as unknown as { moveraCredit: { pairs: { default: number; min: number; max: number } } }).moveraCredit.pairs;

/** CreditPairRow (openapi): one rider-driver pair. */
export type CreditPairRow = { riderId: string; driverId: string; trips: number; creditTrips: number; credit: LiveMoney; weeksOver: number; firstAt: string; lastAt: string };
/** CreditPairPage (openapi). */
export type CreditPairPage = { country: string; from: string; to: string; threshold: number; items: CreditPairRow[]; nextCursor?: string | null };

export const PAIRS_PATH = "/admin/finance/credit-pairs";
/** The threshold's range (contract pairs.min–pairs.max, 2–50). */
export const PAIR_THRESHOLD = { min: PAIRS.min, max: PAIRS.max, default: PAIRS.default } as const;
/** The longest period the server takes, in weeks; and the default it uses when no dates are sent. */
export const PAIRS_MAX_WEEKS = 26;
export const PAIRS_DEFAULT_WEEKS = 4;
export const PAIRS_PAGE_LIMIT = 50;

const DAY_MS = 86_400_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayMs = (day: string) => (DAY.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN);

export type PairsFilter = { country: string; fromDay: string; toDay: string; minTripsText: string };
export type PairsProblem = "both_dates" | "invalid_period" | "threshold";

/**
 * What is wrong with the typed filter, or null. Dates: both or none (none = the server's last 4 payout weeks); From
 * before or on To; at most 26 weeks (the server answers 400 invalid_period for the same). Threshold: empty (the
 * country's own setting) or a whole number 2–50.
 */
export function pairsProblem(filter: PairsFilter): PairsProblem | null {
  const text = filter.minTripsText.trim();
  if (text !== "") {
    const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
    if (!(value >= PAIR_THRESHOLD.min && value <= PAIR_THRESHOLD.max)) return "threshold";
  }
  if (!filter.fromDay && !filter.toDay) return null;
  if (!filter.fromDay || !filter.toDay) return "both_dates";
  const from = dayMs(filter.fromDay);
  const to = dayMs(filter.toDay) + DAY_MS;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) return "invalid_period";
  if (to - from > PAIRS_MAX_WEEKS * 7 * DAY_MS) return "invalid_period";
  return null;
}

/**
 * The query of a valid filter. The To day is included: `to` is the start of the day after it. Nothing is sent for an
 * empty date or threshold, so the server uses its defaults (last 4 payout weeks, the country's pairTripsPerWeek).
 */
export function pairsQuery(filter: PairsFilter, page: { cursor?: string | null; limit?: number } = {}): string {
  const query = new URLSearchParams({ country: filter.country });
  if (filter.fromDay && filter.toDay) {
    query.set("from", new Date(dayMs(filter.fromDay)).toISOString());
    query.set("to", new Date(dayMs(filter.toDay) + DAY_MS).toISOString());
  }
  const text = filter.minTripsText.trim();
  if (text !== "") query.set("minTrips", String(Number(text)));
  if (page.cursor) query.set("cursor", page.cursor);
  if (page.limit) query.set("limit", String(page.limit));
  return query.toString();
}

/** The columns of the table, in order: ids, counts and money only (never a name, a phone or a position). */
export const PAIR_COLUMNS = ["riderId", "driverId", "trips", "creditTrips", "credit", "weeksOver", "firstAt", "lastAt"] as const;
export const PAIR_COLUMN_LABEL: Record<(typeof PAIR_COLUMNS)[number], string> = {
  riderId: "Rider id",
  driverId: "Driver id",
  trips: "Trips together",
  creditTrips: "Trips with a Movera promotion",
  credit: "Movera promotion",
  weeksOver: "Weeks at or over the number",
  firstAt: "First trip",
  lastAt: "Last trip",
};
