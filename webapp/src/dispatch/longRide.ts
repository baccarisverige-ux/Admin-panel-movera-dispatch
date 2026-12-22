import contract from "../../../contracts/contract.json" with { type: "json" };
import type { MessageKey } from "../i18n/index.ts";
import { contractAtLeast } from "./rideCheckServer.ts";
import { marketOfZone } from "../markets/markets.ts";

/**
 * Job 21, the long ride (contract v0.18.236, contract.json#longRide.settings): DriverAppConfig.longRide per zone, OFF by
 * default. measure = the server only writes down when it would have asked; on = the rider is asked. null = that limit is
 * off. Read as the server reads it: a missing field is its default, a wrong value makes the mode off, a raise above 50
 * counts as 50.
 */
export type LongRideMode = "off" | "measure" | "on";
export type LongRide = { mode: LongRideMode; extraMinutes: number | null; extraKm: number | null; extraPercent: number | null; minDelayMinutes: number; maxRaisePercent: number; reminderMinutes: number; neverCategories?: string[] };
/** neverCategories (v0.18.245): the category ids never asked. [] = none, on purpose; missing = nobody filled it in yet. */
type NumberField = Exclude<keyof LongRide, "mode" | "neverCategories">;

const C = contract as unknown as { configDefaults: { longRide: LongRide }; longRide: { settings: { ranges: Record<NumberField, [number, number]>; nullable: NumberField[] } } };
export const LONG_RIDE_DEFAULTS: LongRide = C.configDefaults.longRide;
export const LONG_RIDE_RANGES = C.longRide.settings.ranges;
const NULLABLE = C.longRide.settings.nullable;
const FIELDS = Object.keys(LONG_RIDE_RANGES) as NumberField[];
/** The percent a zone starts with when its switch is turned on (the owner's earlier number; the contract's default is off). */
export const PERCENT_WHEN_ON = 30;

/** The first contract version whose server keeps these settings. */
export const LONG_RIDE_SINCE = "0.18.236";
/** B10b (row L-LONG-RIDE-CARD-REFUSED): the card says it before anything is chosen. */
export const LONG_RIDE_SERVER_LOCKED: MessageKey = "Measure only and On are locked: this server does not keep long rides yet.";
/** The server keeps the long ride: its contract (GET /healthz) is 0.18.236 or later; one that does not say is not trusted (like the publish check). */
export const longRideServerReady = (serverContract: string | null | undefined): boolean => contractAtLeast(serverContract, LONG_RIDE_SINCE);
/** A choice of the card that cannot be picked: Measure only and On without a server that keeps them, On without the VAT rule. Off and the stored choice never. */
export function longRideModeLocked(mode: LongRideMode, current: LongRideMode, { noServer, noVat }: { noServer: boolean; noVat: boolean }): boolean {
  if (mode === current || mode === "off") return false;
  return noServer || (mode === "on" && noVat);
}
/**
 * B14 (row L-LONG-RIDE-ENGLISH): the server refuses the long ride setting after the page's own checks passed (another
 * admin changed something meanwhile). The words the page already has, when the cause is known
 * (contract.json#longRide.adminTexts); null = the usual refusal text stays. noVat: the zones whose country has no VAT
 * rule for the line any more (read again after the refusal).
 */
export function longRideRefusal(error: { status: number; reason: string | null }, changes: readonly { id: string; after: unknown }[], noVat: ReadonlySet<string>): MessageKey | null {
  if (!changes.length) return null;
  if (error.status === 403 && error.reason === "super_admin_only") return LONG_RIDE_SUPER_ONLY;
  if (error.status !== 400 || error.reason !== "invalid_document") return null;
  const on = changes.filter((change) => longRideOf(change.after).mode === "on");
  if (on.some((change) => change.id.startsWith("standard-"))) return LONG_RIDE_STANDARD_ON;
  return on.some((change) => noVat.has(change.id)) ? LONG_RIDE_NO_VAT : null;
}
/** The first contract version whose server keeps neverCategories. */
export const NEVER_CATEGORIES_SINCE = "0.18.245";
export const LONG_RIDE_SERVER_OLD: MessageKey = "Long ride: the server must be updated before you can change these settings. Nothing was saved.";
export const LONG_RIDE_SUPER_ONLY: MessageKey = "Long ride: only a Super admin can change these settings. Nothing was saved.";
export const LONG_RIDE_NO_VAT: MessageKey = "Long ride: On needs the country's VAT rule for the invoice line Long ride (Settings › Invoices). Nothing was saved.";
/** contract.json#longRide.adminTexts.neverCategoriesMissing (v0.18.245). */
export const LONG_RIDE_NO_CATEGORIES: MessageKey = "Long ride: before On in France, choose the categories that are never asked, or choose none. Nothing was saved.";
export const LONG_RIDE_STANDARD_ON: MessageKey = "Long ride: a country's Standard can be Off or Measure only. Turn it On zone by zone.";
export const LONG_RIDE_ON_QUESTION: MessageKey = "Turn on the long ride question in this zone? After you publish, riders here are asked to pay more when a ride gets much longer. Needed first: the lawyer's answer and the owner's yes for this zone.";

const inRange = (value: unknown, field: NumberField) => typeof value === "number" && Number.isInteger(value) && value >= LONG_RIDE_RANGES[field][0] && value <= LONG_RIDE_RANGES[field][1];
const isStandard = (zoneId: string) => zoneId.startsWith("standard-");

export function longRideOf(raw: unknown): LongRide {
  const own = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = { ...LONG_RIDE_DEFAULTS };
  let wrong = own["mode"] !== undefined && !["off", "measure", "on"].includes(own["mode"] as string);
  if (!wrong && own["mode"] !== undefined) out.mode = own["mode"] as LongRideMode;
  for (const field of FIELDS) {
    const value = own[field];
    if (value === undefined) continue;
    if (value === null && NULLABLE.includes(field)) (out as Record<NumberField, number | null>)[field] = null;
    else if (field === "maxRaisePercent" && typeof value === "number" && value > LONG_RIDE_RANGES[field][1]) out[field] = LONG_RIDE_RANGES[field][1];
    else if (inRange(value, field)) out[field] = value as number;
    else wrong = true;
  }
  const never = own["neverCategories"];
  if (Array.isArray(never) && never.every((id) => typeof id === "string")) out.neverCategories = [...new Set(never as string[])];
  else if (never !== undefined) wrong = true;
  return wrong ? { ...out, mode: "off" } : out;
}

export const sameLongRide = (a: unknown, b: unknown) => JSON.stringify(longRideOf(a)) === JSON.stringify(longRideOf(b));
export const turnsLongRideOn = (before: unknown, after: unknown) => longRideOf(before).mode !== "on" && longRideOf(after).mode === "on";

export const sameNeverCategories = (a: unknown, b: unknown) => JSON.stringify(longRideOf(a).neverCategories) === JSON.stringify(longRideOf(b).neverCategories);
/** In France On is refused until the never asked categories are filled in (the taxi categories go there); none is an answer too. */
export const needsNeverCategories = (value: Pick<LongRide, "neverCategories">, zoneId: string) => marketOfZone(zoneId)?.id === "FR" && value.neverCategories === undefined;

/** What stops a publish: the server would answer 400 invalid_document. */
export function longRideIssues(value: LongRide | undefined, zoneId: string): string[] {
  if (!value) return [];
  const issues = FIELDS.filter((field) => !(value[field] === null && NULLABLE.includes(field)) && !inRange(value[field], field))
    .map((field) => `${LONG_RIDE_LABELS[`longRide.${field}`]}: ${LONG_RIDE_RANGES[field][0]} to ${LONG_RIDE_RANGES[field][1]}, whole numbers.`);
  if (value.mode === "on" && isStandard(zoneId)) issues.push(LONG_RIDE_STANDARD_ON);
  if (value.mode === "on" && needsNeverCategories(value, zoneId)) issues.push(LONG_RIDE_NO_CATEGORIES);
  return issues;
}

/**
 * The server's own refusals of a long ride (contract v0.18.245, contract.json#longRide.adminTexts): they come in English,
 * for example when another admin changed the setting or the VAT rule while this page was open. Their words are the panel's.
 */
const SERVER_REFUSALS: readonly MessageKey[] = [
  LONG_RIDE_SUPER_ONLY,
  LONG_RIDE_NO_VAT,
  "Long ride: before On in France, choose the categories that are never asked, or choose none. Nothing was saved.",
  "Long ride: one of the categories that are never asked does not exist. Nothing was saved.",
];
/** The panel's sentence for a server refusal of a long ride; null = not about the long ride. */
export function longRideRefusalText(error: unknown): MessageKey | null {
  const message = error instanceof Error ? error.message : "";
  if (message === "The question for a much longer ride is switched on per zone, not in a country's standard.") return LONG_RIDE_STANDARD_ON;
  return SERVER_REFUSALS.find((text) => text === message) ?? null;
}

/**
 * "Copy to other zones" gives the numbers, and Off or Measure only. It never turns the question ON: that is one zone at
 * a time, after the question (the owner's yes is per zone). The never asked categories stay each zone's own answer too.
 */
export function copiedLongRide(from: LongRide | undefined, to: LongRide | undefined): LongRide | undefined {
  if (sameLongRide(from, to)) return to;
  const source = longRideOf(from);
  const { mode, neverCategories } = longRideOf(to);
  delete source.neverCategories;
  return { ...source, mode: source.mode === "on" ? mode : source.mode, ...(neverCategories ? { neverCategories } : {}) };
}

/** Change-list labels (Dispatch publish review). */
export const LONG_RIDE_LABELS: Record<string, MessageKey> = {
  "longRide.mode": "Long ride",
  "longRide.extraMinutes": "Long ride: minutes longer",
  "longRide.extraKm": "Long ride: kilometres longer",
  "longRide.extraPercent": "Long ride: percent longer",
  "longRide.minDelayMinutes": "Long ride: percent counts only above (min)",
  "longRide.maxRaisePercent": "Long ride: highest raise (%)",
  "longRide.reminderMinutes": "Long ride: reminder after (min)",
  "longRide.neverCategories": "Long ride: never asked for",
};
export const LONG_RIDE_MODE_WORDS: Record<LongRideMode, MessageKey> = { off: "Off", measure: "Measure only", on: "On" };
