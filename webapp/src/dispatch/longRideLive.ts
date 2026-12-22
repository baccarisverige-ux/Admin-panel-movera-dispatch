import type { MessageKey } from "../i18n/index.ts";
import { INVOICE_COUNTRIES, type InvoiceSettings } from "../live/invoiceAdmin.ts";

/** Job 21 (contract v0.18.236): what the Long ride card reads from the server besides the zone's own settings. */
type Reader = { json: <T>(path: string) => Promise<T> };
type Money = { amountMinor: number; currency: string };
export type LongRideRow = { tripId: string; zoneId: string; mode: "measure" | "on"; dueAt: string; reasons: string[]; extraMinutes?: number; extraKm?: number; driverLeftRoute: boolean; agreedPrice: Money; maxPrice: Money };

export const LIST_DAYS = 7;
export const LIST_ROWS = 20;

/** GET /admin/long-rides: the zone's last 7 days, newest first. null = the server does not have the list yet. */
export async function loadLongRides(http: Reader, zoneId: string, now: number): Promise<{ total: number; rows: LongRideRow[] } | null> {
  const query = new URLSearchParams({ zoneId, from: new Date(now - LIST_DAYS * 86_400_000).toISOString(), limit: String(LIST_ROWS) });
  try {
    const page = await http.json<{ items: LongRideRow[]; total: number }>(`/admin/long-rides?${query}`);
    return { total: page.total, rows: page.items.slice(0, LIST_ROWS) };
  } catch (error) {
    if ((error as { status?: number } | null)?.status === 404) return null;
    throw error;
  }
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
