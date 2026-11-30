import contract from "../../../contracts/contract.json" with { type: "json" };

/**
 * v0.18.186 (contract.json#upgradeWhileSearching; owner 2026-11-29 "Everything now", upgrade rule, correction "Premium ask
 * to add money"): the upgrade-while-searching offer per zone or the country standard (DispatchDocument.upgradeOffer).
 * The ladder maps the booked category to its offer: a category, "raise" (add price), "none" or "next" (next higher price).
 */
export type UpgradeOffer = { on: boolean; validitySeconds: number; ladder: Record<string, string> };

const D = contract.configDefaults.dispatch.zone.upgradeOffer as UpgradeOffer;
export const UPGRADE_VALIDITY_RANGE = { min: 10, max: 120 } as const;
export const UPGRADE_SPECIAL = ["next", "raise", "none"] as const;
const CATEGORY = /^[a-z][a-z0-9_]{1,31}$/;

export function upgradeOfferDefault(): UpgradeOffer {
  return { on: D.on, validitySeconds: D.validitySeconds, ladder: { ...D.ladder } };
}

/** The server's document value; a missing or bad part keeps the contract default (as the server reads it). */
export function upgradeOfferOf(raw: unknown): UpgradeOffer {
  const out = upgradeOfferDefault();
  if (!raw || typeof raw !== "object") return out;
  const v = raw as { on?: unknown; validitySeconds?: unknown; ladder?: unknown };
  if (typeof v.on === "boolean") out.on = v.on;
  if (typeof v.validitySeconds === "number" && Number.isInteger(v.validitySeconds) && v.validitySeconds >= UPGRADE_VALIDITY_RANGE.min && v.validitySeconds <= UPGRADE_VALIDITY_RANGE.max) out.validitySeconds = v.validitySeconds;
  if (v.ladder && typeof v.ladder === "object") {
    for (const [from, to] of Object.entries(v.ladder as Record<string, unknown>)) {
      if (CATEGORY.test(from) && typeof to === "string" && ((UPGRADE_SPECIAL as readonly string[]).includes(to) || CATEGORY.test(to))) out.ladder[from] = to;
    }
  }
  return out;
}

/**
 * v0.18.191 (contract.json#cancelFreeAnyTime.popup; owner 2026-11-30 mockup v3 "Yes, build"): the floating upgrade card on
 * the rider's search screen: how long it shows (count-down, then it closes) and its one soft sound (DispatchDocument.upgradePopup).
 */
export type UpgradePopup = { seconds: number; sound: boolean };
const P = (contract.configDefaults.dispatch.zone as unknown as { upgradePopup: UpgradePopup }).upgradePopup;
export const UPGRADE_POPUP_RANGE = { min: 10, max: 120 } as const;
export function upgradePopupDefault(): UpgradePopup {
  return { seconds: P.seconds, sound: P.sound };
}
export function upgradePopupOf(raw: unknown): UpgradePopup {
  const out = upgradePopupDefault();
  if (!raw || typeof raw !== "object") return out;
  const v = raw as { seconds?: unknown; sound?: unknown };
  if (typeof v.seconds === "number" && Number.isInteger(v.seconds) && v.seconds >= UPGRADE_POPUP_RANGE.min && v.seconds <= UPGRADE_POPUP_RANGE.max) out.seconds = v.seconds;
  if (typeof v.sound === "boolean") out.sound = v.sound;
  return out;
}

/** The categories the card lists: the contract seed, in its order. */
export const UPGRADE_CATEGORIES: ReadonlyArray<{ id: string; label: string }> = contract.categories.seed.map((id) => ({ id, label: (contract.categories.labels as Record<string, string>)[id] ?? id }));

/** The rows of the ladder: the zone's catalog categories (Pricing), else the seed. */
export function upgradeCategoriesOf(catalog: readonly { id: string; label: string }[] | undefined): ReadonlyArray<{ id: string; label: string }> {
  return catalog && catalog.length ? catalog.map(({ id, label }) => ({ id, label })) : UPGRADE_CATEGORIES;
}

/** The offer of a booked category (missing = next). */
export const upgradeStepOf = (offer: UpgradeOffer, categoryId: string): string => offer.ladder[categoryId] ?? "next";

export function upgradeIssues(offer: UpgradeOffer): string[] {
  const issues: string[] = [];
  if (!Number.isInteger(offer.validitySeconds) || offer.validitySeconds < UPGRADE_VALIDITY_RANGE.min || offer.validitySeconds > UPGRADE_VALIDITY_RANGE.max) issues.push("Upgrade offer valid: 10 to 120 seconds.");
  if (Object.entries(offer.ladder).some(([from, to]) => from === to)) issues.push("Upgrade ladder: a category cannot upgrade to itself.");
  return issues;
}
