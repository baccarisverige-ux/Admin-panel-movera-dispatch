import { tr } from "../i18n/index.ts";
import { ApiError } from "../api/httpClient.ts";
import { readNumber } from "../pricing/numberInput.ts";
import { errorText } from "./format.ts";
import type { LiveClient } from "./session.ts";

/**
 * v0.18.226 (Fable security H2 / fix plan step 4, owner Q1 2026-12-16; contract.json#cardPayments.cardTestingLimits):
 * card testing is stopped per rider by the SERVER (refused card attempts counted in its database; 3 in an hour or 10 in
 * a day block card methods for 24 h; pay in car keeps working). The admin only reads and changes what the server has:
 * - GET /admin/payments/card-limits (finance.read) → AdminCardTestingLimits { perHour, perDay, blockHours, updatedAt, updatedBy? }
 * - PUT /admin/payments/card-limits (settings.publish) { perHour, perDay, blockHours, reason } → the same (audited)
 * - GET /admin/riders/{riderId}/card-block (finance.read) → AdminRiderCardBlock
 * - POST /admin/riders/{riderId}/card-block/clear (finance.edit) { reason } → AdminRiderCardBlock (Unblock, audited)
 * Nothing is counted or decided here; a body the page cannot read is null (never shown with made-up values).
 */
export type CardLimits = { perHour: number; perDay: number; blockHours: number; updatedAt: string; updatedBy?: string };
export type CardAttemptSource = "setup_failed" | "card_save" | "hold" | "switch" | "route_change" | "reconfirm" | "adopt" | "wallet_check";
export type RiderCardBlock = { blocked: boolean; until?: string; blockedAt?: string; failuresLastHour: number; failuresLastDay: number; lastSources: CardAttemptSource[] };

/** contract cardTestingLimits.defaults and bounds (the server checks them again). */
export const CARD_LIMIT_DEFAULTS = { perHour: 3, perDay: 10, blockHours: 24 } as const;
export const CARD_LIMIT_BOUNDS = { perHour: [1, 20], perDay: [1, 100], blockHours: [1, 168] } as const;
export const CARD_LIMITS_PATH = "/admin/payments/card-limits";
export const riderCardBlockPath = (riderId: string) => `/admin/riders/${encodeURIComponent(riderId)}/card-block`;

/** English keys (tr() translates them where shown). */
export const SOURCE_LABEL: Record<CardAttemptSource, string> = {
  setup_failed: "Card add refused by the bank",
  card_save: "Card of another account",
  hold: "Booking: card refused",
  switch: "Payment change: card refused",
  // Also a raised offer: the server writes route_change for every hold of a higher price.
  route_change: "Higher price: card refused",
  reconfirm: "Confirm again: card refused",
  adopt: "Bank check did not match",
  wallet_check: "Apple Pay / Google Pay check failed",
};
export const CARD_LIMITS_RULE = "Refused card attempts are counted per rider by the server. When a rider reaches the number per hour or per day, card, Apple Pay and Google Pay are blocked for the block time. Pay in car and the wallet keep working. A good card does not reset the count.";

const SOURCES = Object.keys(SOURCE_LABEL) as CardAttemptSource[];
const whole = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

export function cardLimitsOf(body: unknown): CardLimits | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const perHour = whole(b["perHour"], ...CARD_LIMIT_BOUNDS.perHour);
  const perDay = whole(b["perDay"], ...CARD_LIMIT_BOUNDS.perDay);
  const blockHours = whole(b["blockHours"], ...CARD_LIMIT_BOUNDS.blockHours);
  if (perHour === null || perDay === null || blockHours === null || typeof b["updatedAt"] !== "string") return null;
  return { perHour, perDay, blockHours, updatedAt: b["updatedAt"], ...(typeof b["updatedBy"] === "string" ? { updatedBy: b["updatedBy"] } : {}) };
}

export function riderCardBlockOf(body: unknown): RiderCardBlock | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const hour = whole(b["failuresLastHour"], 0, Number.MAX_SAFE_INTEGER);
  const day = whole(b["failuresLastDay"], 0, Number.MAX_SAFE_INTEGER);
  if (typeof b["blocked"] !== "boolean" || hour === null || day === null || !Array.isArray(b["lastSources"])) return null;
  if (b["blocked"] && typeof b["until"] !== "string") return null;
  return {
    blocked: b["blocked"],
    ...(typeof b["until"] === "string" ? { until: b["until"] } : {}),
    ...(typeof b["blockedAt"] === "string" ? { blockedAt: b["blockedAt"] } : {}),
    failuresLastHour: hour,
    failuresLastDay: day,
    lastSources: (b["lastSources"] as unknown[]).filter((s): s is CardAttemptSource => typeof s === "string" && (SOURCES as string[]).includes(s)),
  };
}

/** What a box of the form means: digits only ("10.000" can mean two numbers and is asked again); NaN for any other text. */
export const limitNumber = (raw: string): number => readNumber(raw, 0);

/** The form's numbers: a whole number inside the bounds, else the field's own problem (shown under it). */
export function limitProblem(field: keyof typeof CARD_LIMIT_BOUNDS, raw: string): string | null {
  const [lo, hi] = CARD_LIMIT_BOUNDS[field];
  const n = limitNumber(raw);
  return Number.isInteger(n) && n >= lo && n <= hi ? null : tr("A whole number from {0} to {1}.", [String(lo), String(hi)]);
}

/** Fable step 1 S1: the day limit is at least the hour limit (else the server answers 400 card_limits_invalid). */
export function limitsPairProblem(perHour: string, perDay: string): string | null {
  const h = limitNumber(perHour);
  const d = limitNumber(perDay);
  return Number.isInteger(h) && Number.isInteger(d) && d < h ? tr("Refused attempts per day must be at least the number per hour.") : null;
}

export async function loadCardLimits(client: LiveClient): Promise<CardLimits | null> {
  return cardLimitsOf(await client.json(CARD_LIMITS_PATH));
}

export async function saveCardLimits(client: LiveClient, values: { perHour: number; perDay: number; blockHours: number }, reason: string): Promise<CardLimits | null> {
  const why = reason.trim();
  if (why.length < 3) throw new Error(tr("Write a reason."));
  return cardLimitsOf(await client.put(CARD_LIMITS_PATH, { ...values, reason: why.slice(0, 300) }));
}

export async function loadRiderCardBlock(client: LiveClient, riderId: string): Promise<RiderCardBlock | null> {
  return riderCardBlockOf(await client.json(riderCardBlockPath(riderId)));
}

export async function unblockRiderCards(client: LiveClient, riderId: string, reason: string): Promise<RiderCardBlock | null> {
  const why = reason.trim();
  if (why.length < 3) throw new Error(tr("Write a reason."));
  return riderCardBlockOf(await client.post(`${riderCardBlockPath(riderId)}/clear`, { reason: why.slice(0, 300) }));
}

/** The server's reasons of these calls, in the panel's language (never the server's English). */
export function cardLimitsErrorText(error: unknown): string {
  if (error instanceof ApiError && error.reason === "card_block_not_found") return tr("This rider is not blocked any more. The page was reloaded.");
  if (error instanceof ApiError && error.reason === "reason_required") return tr("Write a reason.");
  if (error instanceof ApiError && error.reason === "card_limits_invalid") return tr("Refused attempts per day must be at least the number per hour.");
  if (error instanceof ApiError && error.status === 400) return tr("Check the numbers: each must be a whole number inside its limits.");
  if (error instanceof ApiError && error.status === 403) return tr("Your role cannot do that.");
  return errorText(error);
}
