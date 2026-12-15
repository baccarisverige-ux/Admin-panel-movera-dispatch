import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * v0.18.223 (contract.json#cardPayments; owner 2026-12-14 "I want Stripe and Apple Pay works for everything", Fable
 * answers Q1-Q9): per zone, card + Apple Pay for ride fares (switch, default OFF) and the extra % held on the card at
 * booking (default 20, 0-100, editable). Sent as the rider and driver documents' cardPayments. Countries in
 * cardPayments.cashOnlyCountries (Tunisia) stay cash only: the switch is locked off. The same reading rules as the server:
 * a missing or bad value = the default.
 */
export type CardPayments = { on: boolean; holdPercent: number };

type CP = { defaults: { on: boolean; holdPercent: number; holdPercentMin: number; holdPercentMax: number }; cashOnlyCountries: string[] };
const C = (contract as unknown as { cardPayments?: CP }).cardPayments;
const D = C?.defaults ?? { on: false, holdPercent: 20, holdPercentMin: 0, holdPercentMax: 100 };
export const HOLD_PERCENT_MIN = D.holdPercentMin;
export const HOLD_PERCENT_MAX = D.holdPercentMax;
export const CASH_ONLY_COUNTRIES: readonly string[] = C?.cashOnlyCountries ?? ["TN"];

export function cardPaymentsDefault(): CardPayments {
  return { on: D.on, holdPercent: D.holdPercent };
}

export function isCashOnlyCountry(country: string | undefined): boolean {
  return Boolean(country) && CASH_ONLY_COUNTRIES.includes(String(country).toUpperCase());
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const okPct = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= HOLD_PERCENT_MIN && v <= HOLD_PERCENT_MAX;

/** The setting read from a stored value (rider document or the zone rules); in a cash-only country always off. */
export function cardPaymentsOf(raw: unknown, country?: string): CardPayments {
  const own = isObj(raw) ? raw : {};
  const d = cardPaymentsDefault();
  const on = typeof own["on"] === "boolean" ? own["on"] : d.on;
  return { on: isCashOnlyCountry(country) ? false : on, holdPercent: okPct(own["holdPercent"]) ? own["holdPercent"] : d.holdPercent };
}

/** The typed hold % made whole and kept inside 0-100. */
export function clampHoldPercent(value: number): number {
  if (!Number.isFinite(value)) return cardPaymentsDefault().holdPercent;
  return Math.min(HOLD_PERCENT_MAX, Math.max(HOLD_PERCENT_MIN, Math.round(value)));
}

/** What the rider's card is held for at booking, in minor units: ceil(price x (100 + holdPercent) / 100). */
export function holdAmountMinor(priceMinor: number, holdPercent: number): number {
  return Math.ceil((priceMinor * (100 + holdPercent)) / 100);
}

/** Fable review 2026-12-14: the question asked before card is switched ON (an i18n key, translated by the card). */
export const CARD_ON_QUESTION = "Turn on card and Apple Pay in this zone? After you publish, riders here can pay by card and Apple Pay.";

/**
 * Switching card ON asks first (riders in the zone see card and Apple Pay at the next publish); OFF needs no question.
 * The question is the browser's own confirm; no browser (tests) = not confirmed.
 */
export function confirmCardOn(text: string, ask: ((text: string) => boolean) | undefined = globalThis.confirm?.bind(globalThis)): boolean {
  return ask ? ask(text) : false;
}

/** True when `after` has card ON in a zone where `before` had it off (a cash-only country is always off: never). */
export function turnsCardOn(before: unknown, after: unknown, country?: string): boolean {
  return !cardPaymentsOf(before, country).on && cardPaymentsOf(after, country).on;
}

/**
 * Fable 2 C: "Copy to other zones" and the Dispatch presets ask the same question as the Card & Apple Pay switch before
 * they turn card ON in a zone (one question for the whole copy); declined = nothing is changed. No card turned ON = no
 * question.
 */
export function confirmCardChanges(changes: ReadonlyArray<{ before: unknown; after: unknown }>, country: string | undefined, text: string, ask: ((text: string) => boolean) | undefined = globalThis.confirm?.bind(globalThis)): boolean {
  if (!changes.some((change) => turnsCardOn(change.before, change.after, country))) return true;
  return confirmCardOn(text, ask);
}
