/**
 * Live KPIs (contract v0.9.0 §16, GET /admin/kpis): today counted live by the server, earlier days from the nightly
 * summary. A total is only shown when every day of the period is there; a missing day (not summarized yet) makes it
 * "Not connected yet" (NaN), never a smaller number. Tips, refunds and Movera earnings come since v0.10.3 (NaN from
 * an older server); pickup wait is not in the summary (NaN).
 */
import type { EarningsReport, Totals } from "../dashboard/earnings.ts";
import type { PeriodWindow } from "../dashboard/period.ts";
import type { KpiDay } from "./types.ts";
import { zoneById } from "../markets/markets.ts";
import contract from "../../../contracts/contract.json" with { type: "json" };

/** contract.json#kpis.maxDays (400): the most days one GET /admin/kpis accepts (else 400 invalid_range). */
export const KPI_MAX_DAYS = (contract as unknown as { kpis: { maxDays: number } }).kpis.maxDays;

const addDays = (day: string, n: number) => {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
};

/**
 * Launch fix (admin click-through 2026-11-19): Year asks this year AND last year to compare (2025-01-01..2026-11-19,
 * 688 days), more than the server takes. Split [fromDate, toDate] into back-to-back parts of at most maxDays.
 */
export function kpiRanges(fromDate: string, toDate: string, maxDays = KPI_MAX_DAYS): { fromDate: string; toDate: string }[] {
  const out: { fromDate: string; toDate: string }[] = [];
  for (let start = fromDate; start <= toDate; ) {
    const last = addDays(start, maxDays - 1);
    const end = last < toDate ? last : toDate;
    out.push({ fromDate: start, toDate: end });
    start = addDays(end, 1);
  }
  return out;
}

/** GET /admin/kpis over any span: one request per part, the days joined. */
export async function fetchKpiDays(get: (path: string) => Promise<{ days: KpiDay[] }>, fromDate: string, toDate: string, filter: string): Promise<{ days: KpiDay[] }> {
  const parts = await Promise.all(kpiRanges(fromDate, toDate).map((r) => get(`/admin/kpis?fromDate=${r.fromDate}&toDate=${r.toDate}${filter ? `&${filter}` : ""}`)));
  return { days: parts.flatMap((part) => part.days) };
}

/** The zone-local day of a moment, YYYY-MM-DD. */
export function localDay(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** Every zone-local day from the start of the window to its end (the end itself excluded at midnight). */
export function daysOf(start: number, end: number, timeZone: string): string[] {
  const first = localDay(start, timeZone);
  const last = localDay(Math.max(start, end - 1), timeZone);
  const out: string[] = [];
  for (let day = first; day <= last; ) {
    out.push(day);
    const next = new Date(`${day}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    day = next.toISOString().slice(0, 10);
  }
  return out;
}

const NONE = NaN;

/** Sums the days of the zones; NaN for a total when a zone-day is missing. */
export function totalsOf(days: readonly KpiDay[], zoneIds: readonly string[], dates: readonly string[]): Totals {
  const have = new Set(days.map((day) => `${day.zoneId}|${day.date}`));
  const complete = zoneIds.length > 0 && dates.length > 0 && zoneIds.every((zone) => dates.every((date) => have.has(`${zone}|${date}`)));
  const wanted = days.filter((day) => zoneIds.includes(day.zoneId) && dates.includes(day.date));
  const sum = (pick: (day: KpiDay) => number) => (complete ? wanted.reduce((total, day) => total + pick(day), 0) : NONE);
  const commission = sum((day) => day.commission);
  return {
    trips: sum((day) => day.completedTrips),
    cancelled: sum((day) => day.cancelledTrips + day.noShows),
    grossMinor: sum((day) => day.gross),
    commissionMinor: commission,
    driverMinor: sum((day) => day.driverEarnings + day.pickupPay + day.driverBonus),
    tipsMinor: sum((day) => day.tips ?? NONE),
    refundsMinor: sum((day) => day.refunds ?? NONE),
    // contract kpis.money.netRevenue (v0.18.13): = Movera earnings; the server already took the refunds off (S5 J5a).
    netMinor: sum((day) => day.moveraEarnings ?? NONE),
    newRiders: sum((day) => day.newRiders),
    newDrivers: sum((day) => day.newDrivers),
    waitMinTotal: NONE,
  };
}

/** The dashboard's report from the server's days: totals, the previous period and one point a day. */
export function kpiReport(days: readonly KpiDay[], zoneIds: readonly string[], window: PeriodWindow, timeZone: string, locale: string): EarningsReport {
  const current = daysOf(window.start, window.end, timeZone);
  const previous = daysOf(window.prevStart, window.prevEnd, timeZone);
  const label = new Intl.DateTimeFormat(locale, { timeZone, day: "numeric", month: "short" });
  const series = current.map((date) => {
    const one = totalsOf(days, zoneIds, [date]);
    return { at: Date.parse(`${date}T12:00:00Z`), label: label.format(new Date(`${date}T12:00:00Z`)), current: one.grossMinor, previous: null };
  });
  const byZone = zoneIds.map((id) => ({ id, label: zoneById(id)?.name ?? id, minor: totalsOf(days, [id], current).grossMinor })).filter((row) => Number.isFinite(row.minor)).sort((a, b) => b.minor - a.minor);
  return { totals: totalsOf(days, zoneIds, current), previous: totalsOf(days, zoneIds, previous), series, byZone, byCategory: [], byMethod: [] };
}

/** One line of Reports › Money (minor units; NaN = "Not connected yet"). */
export type MoneyLine = { key: string; source?: "live" | "summary"; trips: number; bookings: number; moveraEarnings: number; driverEarnings: number; tips: number; refunds: number; net: number; promotionCost: number };

function lineOf(key: string, days: readonly KpiDay[], complete: boolean): MoneyLine {
  const sum = (pick: (day: KpiDay) => number | undefined) => (complete ? days.reduce((total, day) => total + (pick(day) ?? NONE), 0) : NONE);
  const movera = sum((day) => day.moveraEarnings);
  return {
    key,
    trips: sum((day) => day.completedTrips),
    bookings: sum((day) => day.gross),
    moveraEarnings: movera,
    driverEarnings: sum((day) => day.driverEarnings + day.pickupPay + day.driverBonus),
    tips: sum((day) => day.tips),
    refunds: sum((day) => day.refunds),
    net: movera,
    // v0.18.209 (contract.json#moveraCredit.kpi): Movera's credits for its discounts; already taken off moveraEarnings
    // (never a second time). An older server has no field: there was no credit before it, so 0.
    promotionCost: complete ? days.reduce((total, day) => total + (day.promotionCost ?? 0), 0) : NONE,
  };
}

export type MoneyGroup = { currency: string; missing: boolean; total: MoneyLine; zones: MoneyLine[]; days: MoneyLine[] };

/**
 * Reports › Money (contract v0.10.3 kpis.money): the server's zone-days per currency, never added across currencies.
 * Net revenue = Movera earnings (kpis.money.netRevenue v0.18.13: refunds are already taken off, never a second time). A zone missing a day makes that zone's and the currency's totals NaN.
 */
export function moneyGroups(days: readonly KpiDay[], dates: readonly string[]): MoneyGroup[] {
  const currencies = [...new Set(days.map((day) => day.currency))].sort();
  return currencies.map((currency) => {
    const mine = days.filter((day) => day.currency === currency && dates.includes(day.date));
    const zoneIds = [...new Set(mine.map((day) => day.zoneId))].sort();
    const has = (zone: string, date: string) => mine.some((day) => day.zoneId === zone && day.date === date);
    const zoneComplete = (zone: string) => dates.every((date) => has(zone, date));
    const dayComplete = (date: string) => zoneIds.every((zone) => has(zone, date));
    const missing = !zoneIds.every(zoneComplete);
    return {
      currency,
      missing,
      total: lineOf(currency, mine, !missing),
      zones: zoneIds.map((zone) => lineOf(zone, mine.filter((day) => day.zoneId === zone), zoneComplete(zone))),
      days: dates.map((date) => {
        const one = mine.filter((day) => day.date === date);
        return { ...lineOf(date, one, dayComplete(date)), source: one.length && dayComplete(date) ? (one.some((day) => day.source === "live") ? "live" : "summary") : undefined };
      }),
    };
  });
}
