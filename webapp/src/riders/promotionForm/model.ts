import type { MarketId } from "../../markets/markets.ts";
import { codeProblems, voucherUsesProblems, type VoucherCode } from "./voucher.ts";
import { designProblems, type HomeDesign } from "./designs.ts";

/**
 * Lane B job 2 (PROMOTIONS-STEPS-S2 a3, contract 0.18.213 draft): the admin promotion draft and its checks. Plain data,
 * no React, so node tests walk it. Money is in minor units of the country's currency. NOT mounted yet (b4).
 */

export type Languages = { en: string; sv: string; fr: string };
export const LANGUAGES = ["sv", "en", "fr"] as const;

export type Who = { kind: "everyone" } | { kind: "group"; groupId: string } | { kind: "picked"; riderIds: string[] };

export type PromotionDraft = {
  id: string | null;
  country: MarketId;
  name: Languages;
  riderText: Languages;
  who: Who;
  /** P6: percent only in v1; a cap per ride; a minimum fare; the ride types it applies to. Never on tips or fees. */
  discount: { percent: number; maxPerRideMinor: number | null; minFareMinor: number; rideTypes: string[] };
  /** P7: fraud limits, required. minDistanceKm: rides shorter than this get no discount. */
  limits: { ridesPerRider: number | null; totalBudgetMinor: number | null; maxRiders: number | null; minDistanceKm: number };
  /** Zone local dates (yyyy-mm-dd), start inclusive, end inclusive. */
  dates: { start: string; end: string };
  /** P11: band default black, price tag default green #347F54; text colour picked automatically. */
  look: { band: string; priceTag: string };
  code: VoucherCode;
  /** P13: Home screen switch + each design on / off (media from the Home cards uploader). */
  home: { show: boolean; designs: HomeDesign[] };
  /** Owner addition: the Home card (the picture inside the tab on the rider's Home), picked from the card library. Required. */
  cardId: string | null;
};

export const LOOK_DEFAULTS = { band: "#111111", priceTag: "#347F54" } as const;

export type StepId = "name" | "who" | "discount" | "limits" | "dates" | "look" | "card" | "code" | "home" | "review";
export const FORM_STEPS: readonly { id: StepId; number: number; label: string }[] = [
  { id: "name", number: 1, label: "Name" },
  { id: "who", number: 2, label: "Who" },
  { id: "discount", number: 3, label: "Discount" },
  { id: "limits", number: 4, label: "Limits" },
  { id: "dates", number: 5, label: "Dates" },
  { id: "look", number: 6, label: "Look" },
  { id: "card", number: 7, label: "Home card" },
  { id: "code", number: 8, label: "Code" },
  { id: "home", number: 9, label: "Home screen" },
  { id: "review", number: 10, label: "Review" },
];

const empty = (): Languages => ({ en: "", sv: "", fr: "" });

export function newPromotionDraft(country: MarketId): PromotionDraft {
  return {
    id: null,
    country,
    name: empty(),
    riderText: empty(),
    who: { kind: "group", groupId: "" },
    discount: { percent: 0, maxPerRideMinor: null, minFareMinor: 0, rideTypes: [] },
    limits: { ridesPerRider: null, totalBudgetMinor: null, maxRiders: null, minDistanceKm: 1 },
    dates: { start: "", end: "" },
    look: { ...LOOK_DEFAULTS },
    code: { type: "none" },
    home: { show: false, designs: [] },
    cardId: null,
  };
}

export type Problem = { field: string; message: string };

const whole = (n: number | null): n is number => n !== null && Number.isInteger(n) && n > 0;

/** What blocks Save draft: the fraud limits (P7), the discount, the dates, the code. */
export function saveProblems(d: PromotionDraft): Problem[] {
  const out: Problem[] = [];
  if (!d.name.en.trim()) out.push({ field: "name.en", message: "Type a name." });
  if (d.who.kind === "group" && !d.who.groupId) out.push({ field: "who.groupId", message: "Choose a group." });
  if (d.who.kind === "picked" && d.who.riderIds.length === 0) out.push({ field: "who.riderIds", message: "Pick at least one rider." });
  if (!Number.isInteger(d.discount.percent) || d.discount.percent < 1 || d.discount.percent > 100) out.push({ field: "discount.percent", message: "Percent must be a whole number from 1 to 100." });
  if (!whole(d.discount.maxPerRideMinor)) out.push({ field: "discount.maxPerRideMinor", message: "Max discount per ride is required: type an amount above 0." });
  if (!(d.discount.minFareMinor >= 0)) out.push({ field: "discount.minFareMinor", message: "Min fare cannot be below 0." });
  if (d.discount.rideTypes.length === 0) out.push({ field: "discount.rideTypes", message: "Choose at least one ride type." });
  if (!whole(d.limits.ridesPerRider)) out.push({ field: "limits.ridesPerRider", message: "Rides per rider is required." });
  if (!whole(d.limits.totalBudgetMinor)) {
    out.push({ field: "limits.totalBudgetMinor", message: d.who.kind === "everyone" ? "Everyone needs a total budget." : "Total budget is required." });
  }
  if (d.limits.maxRiders !== null && !whole(d.limits.maxRiders)) out.push({ field: "limits.maxRiders", message: "Max riders must be a whole number above 0, or empty." });
  if (!(d.limits.minDistanceKm >= 0)) out.push({ field: "limits.minDistanceKm", message: "Min distance cannot be below 0." });
  if (d.dates.start && d.dates.end && d.dates.end < d.dates.start) out.push({ field: "dates.end", message: "The end is before the start." });
  if (d.code.type === "shared") out.push(...codeProblems(d.code.code, []).map((p) => ({ ...p, field: "code.code" })));
  out.push(...voucherUsesProblems(d.code));
  // Owner addition: a promotion cannot be saved without its Home card.
  if (!d.cardId) out.push({ field: "card.cardId", message: "Choose a Home card." });
  return out;
}

/** What blocks Start: everything of Save, the three languages, the dates, the Home designs and the country switch (P5). */
export function startProblems(d: PromotionDraft, context: { countryOn: boolean }): Problem[] {
  const out = saveProblems(d);
  for (const part of ["name", "riderText"] as const) {
    for (const lang of LANGUAGES) if (!d[part][lang].trim()) out.push({ field: `${part}.${lang}`, message: "Write it in Swedish, English and French before Start." });
  }
  if (!d.dates.start) out.push({ field: "dates.start", message: "Choose a start date." });
  if (!d.dates.end) out.push({ field: "dates.end", message: "Choose an end date." });
  if (d.home.show) {
    out.push(...designProblems(d.home.designs));
    if (!d.home.designs.some((design) => design.on)) out.push({ field: "home.designs", message: "Turn on at least one design, or turn Show on Home off." });
  }
  if (!context.countryOn) out.push({ field: "country", message: "Promotions are off in this country." });
  return out;
}
