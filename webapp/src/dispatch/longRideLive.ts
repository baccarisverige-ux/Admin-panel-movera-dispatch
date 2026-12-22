import { addLocalDays, dayStart } from "../dashboard/time.ts";
import type { MessageKey } from "../i18n/index.ts";
import { INVOICE_COUNTRIES, type InvoiceSettings } from "../live/invoiceAdmin.ts";

/** Job 21 (contract v0.18.236): what the Long ride card reads from the server besides the zone's own settings. */
type Reader = { json: <T>(path: string) => Promise<T> };
type Money = { amountMinor: number; currency: string };
export type LongRideRow = { tripId: string; zoneId: string; mode: "measure" | "on"; dueAt: string; reasons: string[]; extraMinutes?: number; extraKm?: number; driverLeftRoute: boolean; agreedPrice: Money; maxPrice: Money; state?: string; answeredAt?: string; finalPrice?: Money };

export const LIST_DAYS = 7;
const PAGE = 50;
/** Days as YYYY-MM-DD on the clock of timeZone; "" = not chosen. */
export type LongRideFilter = { zoneId: string; mode: "" | "measure" | "on"; from: string; to: string; timeZone: string };

/** GET /admin/long-rides, newest first, one page; next = the server's cursor. null = the server does not have the list yet. */
export async function loadLongRides(http: Reader, filter: LongRideFilter, cursor?: string): Promise<{ total: number; rows: LongRideRow[]; next: string | null } | null> {
  const query = new URLSearchParams();
  if (filter.zoneId) query.set("zoneId", filter.zoneId);
  if (filter.mode) query.set("mode", filter.mode);
  if (filter.from) query.set("from", new Date(dayStart(filter.from, filter.timeZone)).toISOString());
  if (filter.to) query.set("to", new Date(dayStart(addLocalDays(filter.to, 1), filter.timeZone) - 1).toISOString());
  if (cursor) query.set("cursor", cursor);
  query.set("limit", String(PAGE));
  try {
    const page = await http.json<{ items: LongRideRow[]; total: number; nextCursor: string | null }>(`/admin/long-rides?${query}`);
    return { total: page.total, rows: page.items, next: page.nextCursor };
  } catch (error) {
    if ((error as { status?: number } | null)?.status === 404) return null;
    throw error;
  }
}

/**
 * B10b (ANSWERS-B 21:05): a server can say a new contract on /healthz and still have no long ride (the support server
 * says 0.18.245). Its list GET /admin/long-rides answering 404 tells it. Any other answer (a role without trips.read,
 * no connection) is no sign: the publish check still decides.
 */
export async function longRideListThere(http: Reader): Promise<boolean> {
  try {
    await http.json("/admin/long-rides?limit=1");
    return true;
  } catch (error) {
    return (error as { status?: number } | null)?.status !== 404;
  }
}

/** contract.json#longRide.projection: the state of an asked ride in words. */
const STATE_WORDS: Readonly<Record<string, MessageKey>> = {
  open: "Waiting for an answer",
  accepted: "Accepted",
  continued: "Kept the agreed price",
  declined: "The bank said no",
  ended: "The rider ended the ride",
  closed: "Closed without an answer",
};
/** null = a state this panel does not know (shown as nothing). */
export function longRideResult(row: Pick<LongRideRow, "mode" | "state">): MessageKey | null {
  if (row.mode === "measure") return "Only measured";
  return STATE_WORDS[row.state ?? ""] ?? null;
}

/** Why the ride counted, in words: the time (minutes or percent) and the distance. */
export const longRideReasons = (reasons: readonly string[]): MessageKey[] => [
  ...(reasons.some((reason) => reason === "minutes" || reason === "percent") ? (["More time"] as const) : []),
  ...(reasons.includes("km") ? (["Longer way"] as const) : []),
];
export const longRideWhy = (reasons: readonly string[], word: (key: MessageKey) => string = (key) => key) => longRideReasons(reasons).map(word).join(", ");

/** contract.json#longRide.price.line: the invoice line "delay" needs its VAT rule (and the rate it uses) before mode on. */
export function vatRuleReady(settings: Pick<InvoiceSettings, "lineRules" | "vatRatePct"> | null): boolean {
  const rule = settings?.lineRules["delay"];
  return Boolean(rule) && !(rule!.rule === "country_rate" && settings!.vatRatePct === null);
}

/** Asks the server; a country without invoice settings (not Sweden or France) has no VAT rule. A failed read throws. */
export async function readVatRuleReady(http: Reader, country: string): Promise<boolean> {
  if (!INVOICE_COUNTRIES.includes(country)) return false;
  return vatRuleReady(await http.json<InvoiceSettings>(`/admin/invoice-settings/${country}`));
}
