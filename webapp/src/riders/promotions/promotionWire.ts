import type { MarketId } from "../../markets/markets.ts";
import type { Promotion, PromotionInput, PromotionResults, PromotionStatus, PromoNames } from "../../api/promotions.ts";
import { newPromotionDraft, type Languages, type PromotionDraft, type StepId } from "../promotionForm/model.ts";
import { promoCan, type PromoRole } from "../promotionForm/roles.ts";

/**
 * Between the promotion form's draft (riders/promotionForm/model.ts) and the server's shapes (api/promotions.ts,
 * contract 0.18.213 additions, DRAFT), and the small rules of the list: which action a status and a role allow.
 * Plain data, no React, so node tests walk it.
 */
export type MarketFacts = { id: MarketId; currency: string; timeZone: string };

const LANGS = ["sv", "en", "fr"] as const;
const three = (names: PromoNames | undefined): Languages => ({ sv: names?.sv ?? "", en: names?.en ?? "", fr: names?.fr ?? "" });
const filled = (names: Languages): PromoNames => Object.fromEntries(LANGS.filter((l) => names[l].trim()).map((l) => [l, names[l].trim()]));
const dayOf = (local: string) => local.slice(0, 10);
/** The form picks days. A day that did not change keeps the server's own time; a new start day is 00:00, a new end day 23:59. */
const localOf = (day: string, before: string | undefined, time: string) => (before && dayOf(before) === day ? before : `${day}T${time}`);

/** The steps the mounted form leaves out: the contract has no code field yet, and the live panel has no media uploader yet. */
export function hiddenSteps(live: boolean): StepId[] {
  return live ? ["code", "home"] : ["code"];
}

/** Once started (running or paused) only the name, text, end date, colours and Home screen may change. */
export const isLocked = (status: PromotionStatus | undefined) => status === "running" || status === "paused";

/** A server promotion as the form's draft. No ride type chosen on the server means every ride type. */
export function draftOfPromotion(p: Promotion, rideTypeIds: readonly string[]): PromotionDraft {
  return {
    ...newPromotionDraft(p.country as MarketId),
    id: p.promotionId,
    name: three(p.names),
    riderText: three(p.texts),
    who: p.audience === "everyone" ? { kind: "everyone" } : p.audience === "group" ? { kind: "group", groupId: p.groupId ?? "" } : { kind: "picked", riderIds: [...p.pickedRiderIds] },
    discount: { percent: p.percentOff, maxPerRideMinor: p.cap.amountMinor, minFareMinor: p.minFare.amountMinor, rideTypes: p.categoryIds.length ? [...p.categoryIds] : [...rideTypeIds] },
    limits: { ridesPerRider: p.ridesPerRider, totalBudgetMinor: p.budget.amountMinor, maxRiders: p.maxRiders, minDistanceKm: p.minDistanceMeters / 1000 },
    dates: { start: dayOf(p.startsLocal), end: dayOf(p.endsLocal) },
    look: { band: p.look.bandColour, priceTag: p.look.tagColour },
    code: { type: "none" },
    home: { show: p.showOnHome, designs: p.designs.map((d) => ({ id: d.designId, mediaId: d.mediaId, on: d.enabled, description: three(d.descriptions) })) },
    cardId: p.cardId,
  };
}

type WireOptions = { base?: Promotion | null; rideTypeIds?: readonly string[]; keepHome?: boolean };

/**
 * The draft as the body of POST / PUT /admin/promotions. With `base` (an edit): a locked promotion sends every locked
 * field exactly as the server has it, so only what may change can differ; the budget is never changed here (it has its
 * own call). `keepHome`: the Home step is hidden, so Show on Home and the designs stay as stored.
 */
export function inputOfDraft(draft: PromotionDraft, market: MarketFacts, { base = null, rideTypeIds = [], keepHome = false }: WireOptions = {}): PromotionInput {
  const locked = isLocked(base?.status);
  const who = draft.who;
  const all = rideTypeIds.length > 0 && rideTypeIds.every((id) => draft.discount.rideTypes.includes(id)) && draft.discount.rideTypes.length === rideTypeIds.length;
  const keepsAll = Boolean(base) && base!.categoryIds.length === 0 && all;
  const home = keepHome
    ? { showOnHome: base?.showOnHome ?? false, designs: (base?.designs ?? []).map((d) => ({ mediaId: d.mediaId, enabled: d.enabled, descriptions: d.descriptions })) }
    : { showOnHome: draft.home.show, designs: draft.home.designs.map((d) => ({ mediaId: d.mediaId, enabled: d.on, descriptions: filled(d.description) })) };
  const free = {
    names: filled(draft.name),
    texts: filled(draft.riderText),
    endsLocal: localOf(draft.dates.end, base?.endsLocal, "23:59"),
    bandColour: draft.look.band,
    tagColour: draft.look.priceTag,
    ...home,
  };
  if (locked && base) {
    return {
      country: base.country, zoneIds: base.zoneIds, currency: base.currency, timeZone: base.timeZone,
      audience: base.audience, groupId: base.groupId, pickedRiderIds: base.pickedRiderIds,
      percentOff: base.percentOff, capMinor: base.cap.amountMinor, minFareMinor: base.minFare.amountMinor, categoryIds: base.categoryIds,
      ridesPerRider: base.ridesPerRider, budgetMinor: base.budget.amountMinor, maxRiders: base.maxRiders, minDistanceMeters: base.minDistanceMeters,
      startsLocal: base.startsLocal,
      // The written contract lists the Home card with the locked fields: it stays as stored once started.
      cardId: base.cardId,
      ...free,
    };
  }
  return {
    country: draft.country,
    zoneIds: base?.zoneIds ?? [],
    currency: market.currency,
    timeZone: market.timeZone,
    audience: who.kind,
    groupId: who.kind === "group" ? who.groupId : null,
    pickedRiderIds: who.kind === "picked" ? [...who.riderIds] : [],
    percentOff: draft.discount.percent,
    capMinor: draft.discount.maxPerRideMinor ?? 0,
    minFareMinor: draft.discount.minFareMinor,
    categoryIds: keepsAll ? [] : [...draft.discount.rideTypes],
    ridesPerRider: draft.limits.ridesPerRider ?? 0,
    // A draft's budget may change in the form; after Start only the budget call changes it.
    budgetMinor: draft.limits.totalBudgetMinor ?? 0,
    maxRiders: draft.limits.maxRiders,
    minDistanceMeters: Math.round(draft.limits.minDistanceKm * 1000),
    startsLocal: localOf(draft.dates.start, base?.startsLocal, "00:00"),
    cardId: draft.cardId,
    ...free,
  };
}

/* ---------------------------------------------------------------- the list */

export type StatusLabel = "Draft" | "Running" | "Paused" | "Paused: the budget is used up" | "Ended";
/** The status in words; a pause says why (an admin paused it, or the budget is used up). */
export function statusLabelOf(p: Pick<Promotion, "status" | "pausedReason">): StatusLabel {
  if (p.status === "draft") return "Draft";
  if (p.status === "running") return "Running";
  if (p.status === "ended") return "Ended";
  return p.pausedReason === "budget" ? "Paused: the budget is used up" : "Paused";
}

export type ListAction = "edit" | "start" | "pause" | "end" | "budget" | "results";
/**
 * What a row offers. Start: a draft or a paused promotion. Pause: a running one. End: anything not ended. Budget:
 * anything not ended. Start / pause / end / budget are senior actions (roles.ts); editing needs the draft permission
 * (or the colours permission); results are for everyone who may read the list.
 */
export function actionsOf(p: Pick<Promotion, "status">, role: PromoRole): Record<ListAction, boolean> {
  const live = p.status !== "ended";
  return {
    edit: live && (promoCan(role, "saveDraft") || promoCan(role, "editColours")),
    start: (p.status === "draft" || p.status === "paused") && promoCan(role, "start"),
    pause: p.status === "running" && promoCan(role, "pause"),
    end: live && promoCan(role, "pause"),
    budget: live && promoCan(role, "changeBudget"),
    results: true,
  };
}

/** The panel role from the live server's permissions (riders.promotions.start is the senior one). */
export function promoRoleOfPermissions(can: (permission: string) => boolean): PromoRole {
  if (can("riders.promotions.start")) return "senior";
  if (can("riders.promotions")) return "marketing";
  if (can("riders.promotions.look")) return "categoryEditor";
  return "none";
}

export type ListRow = { id: string; name: string; status: StatusLabel; usedMinor: number; budgetMinor: number; usedPct: number; currency: string; starts: string; ends: string; version: number };
/** The name in the admin's language, else English, else any language written. */
export const nameOf = (names: PromoNames, language: string) => names[language as "sv" | "en" | "fr"] || names.en || names.sv || names.fr || "—";
export function listRowOf(p: Promotion, language: string): ListRow {
  const budget = p.budget.amountMinor;
  return {
    id: p.promotionId,
    name: nameOf(p.names, language),
    status: statusLabelOf(p),
    usedMinor: p.budgetUsed.amountMinor,
    budgetMinor: budget,
    usedPct: budget > 0 ? Math.min(100, Math.round((p.budgetUsed.amountMinor / budget) * 100)) : 0,
    currency: p.currency,
    starts: dayOf(p.startsLocal),
    ends: dayOf(p.endsLocal),
    version: p.version,
  };
}

/** What blocks a new budget: a whole amount above 0, and not below what is already used (paid + held). */
export function budgetProblem(budgetMinor: number | null, usedMinor: number): "Type the new budget." | "The budget cannot be lower than what is already used." | null {
  if (budgetMinor === null || !Number.isInteger(budgetMinor) || budgetMinor <= 0) return "Type the new budget.";
  if (budgetMinor < usedMinor) return "The budget cannot be lower than what is already used.";
  return null;
}

/* ---------------------------------------------------------------- results */

export type ResultTile = { label: "Rides with a discount" | "Riders" | "Discount given to riders" | "Credit paid to drivers" | "Budget left"; value: number; money: boolean };
/** The five numbers of the Results screen, in the order shown. */
export function resultTiles(r: PromotionResults): ResultTile[] {
  return [
    { label: "Rides with a discount", value: r.rides, money: false },
    { label: "Riders", value: r.riders, money: false },
    { label: "Discount given to riders", value: r.discountGiven.amountMinor, money: true },
    { label: "Credit paid to drivers", value: r.creditPaid.amountMinor, money: true },
    { label: "Budget left", value: r.budgetLeft.amountMinor, money: true },
  ];
}
