import { tr, type MessageKey } from "../../i18n/core.ts";
import { tooManyDecimals } from "../../pricing/numberInput.ts";

/**
 * v0.18.210 (contract.json#riderGroups; Lane C job 1 step A-3): the "+ Add rule" menu of the New group form and the
 * checks the form runs before it asks the server. The filter list is the contract's (ruleKeys, 26 keys in 6 menu
 * groups, riders-groups-filters.png) as literals until the contract copy is synced to 0.18.210; groupRules.test.ts
 * compares it with contracts/contract.json once the copy has it. NO age, gender or private-data filter exists here.
 *
 * Fable round 3 fix 1 (one definition): this file holds NO segment rule. The built-in groups (New, Loyal, Inactive)
 * and every group's members are the SERVER's (GET /admin/rider-groups); the panel only shows them. riders/segments.ts
 * is not used for groups.
 */

export type RuleKey =
  | "rides" | "rides_category" | "airport_rides" | "night_rides" | "booked_ahead_rides" | "rides_with_stops"
  | "money_spent" | "avg_price" | "promotions_used" | "tips_given" | "unpaid_balance"
  | "joined_days_ago" | "last_ride_days_ago" | "days_without_ride" | "rides_per_week"
  | "rating" | "cancellations" | "no_shows" | "complaints"
  | "zone" | "top_pickup_zone" | "top_dropoff_zone"
  | "language" | "platform" | "app_version" | "notifications_on";
export type MenuGroup = "rides" | "money" | "activity" | "quality" | "place" | "app";
export type ValueType = "count" | "money" | "days" | "number" | "rating" | "zoneIds" | "languages" | "platform" | "version" | "boolean";
export type Op = "gte" | "lte" | "eq" | "in";
export type GroupRule = { key: RuleKey; op: Op; value: unknown; periodDays?: 7 | 30 | 90; categoryIds?: string[] };
export type FilterSpec = { key: RuleKey; group: MenuGroup; label: MessageKey; valueType: ValueType; ops: readonly Op[]; period: boolean; needsCategories?: true };

const CNT: readonly Op[] = ["gte", "lte", "eq"];
const f = (key: RuleKey, group: MenuGroup, label: MessageKey, valueType: ValueType, ops: readonly Op[], period: boolean, needsCategories?: true): FilterSpec =>
  ({ key, group, label, valueType, ops, period, ...(needsCategories ? { needsCategories } : {}) });

/** contract.json#riderGroups.ruleKeys, in the contract's order. */
export const FILTERS: readonly FilterSpec[] = [
  f("rides", "rides", "Number of rides", "count", CNT, true),
  f("rides_category", "rides", "Rides of a type (Comfort, XL...)", "count", CNT, true, true),
  f("airport_rides", "rides", "Airport rides", "count", CNT, true),
  f("night_rides", "rides", "Night rides (22-06)", "count", CNT, true),
  f("booked_ahead_rides", "rides", "Booked-ahead rides", "count", CNT, true),
  f("rides_with_stops", "rides", "Rides with stops", "count", CNT, true),
  f("money_spent", "money", "Money spent", "money", CNT, true),
  f("avg_price", "money", "Average price per ride", "money", CNT, true),
  f("promotions_used", "money", "Promotions used", "count", CNT, true),
  f("tips_given", "money", "Tips given", "count", CNT, true),
  f("unpaid_balance", "money", "Unpaid balance", "money", CNT, false),
  f("joined_days_ago", "activity", "Joined date", "days", CNT, false),
  f("last_ride_days_ago", "activity", "Last ride", "days", CNT, false),
  f("days_without_ride", "activity", "Days without a ride", "days", CNT, true),
  f("rides_per_week", "activity", "Rides per week (habit)", "number", CNT, true),
  f("rating", "quality", "Rating (from drivers)", "rating", CNT, false),
  f("cancellations", "quality", "Cancellations", "count", CNT, true),
  f("no_shows", "quality", "No-shows", "count", CNT, true),
  f("complaints", "quality", "Complaints", "count", CNT, true),
  f("zone", "place", "City / zone", "zoneIds", ["in"], true),
  f("top_pickup_zone", "place", "Most used pickup area", "zoneIds", ["in"], true),
  f("top_dropoff_zone", "place", "Most used drop-off area", "zoneIds", ["in"], true),
  f("language", "app", "Language", "languages", ["in"], false),
  f("platform", "app", "iPhone / Android", "platform", ["eq", "in"], false),
  f("app_version", "app", "App version", "version", CNT, false),
  f("notifications_on", "app", "Notifications on", "boolean", ["eq"], false),
];
export const MENU_GROUPS: readonly { group: MenuGroup; title: MessageKey }[] = [
  { group: "rides", title: "RIDES" }, { group: "money", title: "MONEY" }, { group: "activity", title: "ACTIVITY" },
  { group: "quality", title: "QUALITY" }, { group: "place", title: "PLACE" }, { group: "app", title: "APP" },
];
export const PERIODS: readonly (7 | 30 | 90 | null)[] = [7, 30, 90, null];
export const LIMITS = { nameMax: 60, rulesMax: 10, maxRidersMax: 1_000_000 } as const;
const LANGUAGES = ["en", "fr", "sv"] as const;

export const filterOf = (key: string): FilterSpec | undefined => FILTERS.find((item) => item.key === key);
/** The "+ Add rule" menu: the 6 groups, each with its filters. */
export function addRuleMenu(): { group: MenuGroup; title: MessageKey; filters: FilterSpec[] }[] {
  return MENU_GROUPS.map((g) => ({ ...g, filters: FILTERS.filter((item) => item.group === g.group) }));
}
/** Fable section 6: the QUALITY filters leave riders out; the form shows a warning while one is used or the menu is open. */
export const QUALITY_WARNING: MessageKey = "Quality filters leave riders out. Check that the group stays fair before a promotion uses it.";
export const usesQuality = (rules: readonly { key: string }[]) => rules.some((rule) => filterOf(rule.key)?.group === "quality");

/** A new rule for a filter, with the mockup's defaults (≥, last 30 days where a period applies). */
export function newRule(key: RuleKey): GroupRule {
  const spec = filterOf(key)!;
  const value = spec.valueType === "zoneIds" || spec.valueType === "languages" ? [] : spec.valueType === "boolean" ? true : spec.valueType === "platform" ? "ios" : spec.valueType === "version" ? "" : spec.valueType === "rating" ? 4.5 : 0;
  return { key, op: spec.ops[0]!, value, ...(spec.period ? { periodDays: 30 as const } : {}), ...(spec.needsCategories ? { categoryIds: [] } : {}) };
}

const whole = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
const twoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-9;
/** The same check as the server's rules.ts (filter_not_allowed / invalid_group_rule); null = fine. */
export function ruleProblem(rule: { key: string; op: string; value: unknown; periodDays?: number | null; categoryIds?: unknown }): "filter_not_allowed" | "invalid_group_rule" | null {
  const spec = filterOf(rule.key);
  if (!spec) return "filter_not_allowed";
  if (!spec.ops.includes(rule.op as Op)) return "invalid_group_rule";
  if (rule.periodDays != null && (!spec.period || ![7, 30, 90].includes(rule.periodDays))) return "invalid_group_rule";
  if ((rule.categoryIds !== undefined) !== Boolean(spec.needsCategories)) return "invalid_group_rule";
  if (spec.needsCategories && (!Array.isArray(rule.categoryIds) || rule.categoryIds.length === 0)) return "invalid_group_rule";
  const v = rule.value;
  const list = (ok: (x: unknown) => boolean, max: number) => Array.isArray(v) && v.length >= 1 && v.length <= max && v.every(ok);
  switch (spec.valueType) {
    case "count": case "money": case "days": return whole(v) ? null : "invalid_group_rule";
    case "number": return typeof v === "number" && v >= 0 && twoDecimals(v) ? null : "invalid_group_rule";
    case "rating": return typeof v === "number" && v >= 1 && v <= 5 && twoDecimals(v) ? null : "invalid_group_rule";
    case "boolean": return typeof v === "boolean" ? null : "invalid_group_rule";
    case "zoneIds": return list((x) => typeof x === "string" && x.length > 0, 50) ? null : "invalid_group_rule";
    case "languages": return list((x) => (LANGUAGES as readonly unknown[]).includes(x), 3) ? null : "invalid_group_rule";
    case "platform": return (rule.op === "eq" ? v === "ios" || v === "android" : list((x) => x === "ios" || x === "android", 2)) ? null : "invalid_group_rule";
    case "version": return typeof v === "string" && /^\d{1,6}(\.\d{1,6}){0,3}$/.test(v) ? null : "invalid_group_rule";
  }
}

export const OP_SIGN: Record<Op, string> = { gte: "≥", lte: "≤", eq: "=", in: "in" };
export function periodText(days: number | null | undefined): string {
  if (days === 7) return tr("in last 7 days");
  if (days === 30) return tr("in last 30 days");
  if (days === 90) return tr("in last 90 days");
  return tr("all time");
}
/** Money rules in minor units; the form shows major units ("1 500 kr" = 150000). More decimals than the currency has: null. */
export const minorOf = (major: string, exponent: number): number | null => {
  if (tooManyDecimals(major, exponent)) return null;
  const n = Number(major.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10 ** exponent) : null;
};

/** One line per rule for the list ("Number of rides ≥ 20 in last 30 days"). */
export function ruleSummary(rule: GroupRule, zoneLabel: (zoneId: string) => string = (id) => id, money: (minor: number) => string = String): string {
  const spec = filterOf(rule.key);
  if (!spec) return rule.key;
  const v = rule.value;
  const value = spec.valueType === "money" && typeof v === "number" ? money(v)
    : spec.valueType === "zoneIds" && Array.isArray(v) ? v.map((id) => zoneLabel(String(id))).join(", ")
    : Array.isArray(v) ? v.join(", ")
    : spec.valueType === "boolean" ? (v ? tr("Yes") : tr("No"))
    : String(v);
  const period = spec.period ? ` ${periodText(rule.periodDays)}` : "";
  return `${tr(spec.label)} ${OP_SIGN[rule.op]} ${value}${period}`;
}

/** The live preview's head line ("312 riders match · 188 places left"). */
export function matchesLine(p: { matches: number; placesLeft: number | null; waiting: number }): string {
  const head = tr("{n} riders match", { n: p.matches });
  if (p.placesLeft === null) return head;
  if (p.waiting > 0) return `${head} · ${tr("full: {n} would wait", { n: p.waiting })}`;
  return `${head} · ${tr("{n} places left", { n: p.placesLeft })}`;
}
/** The list's max / waiting cells. */
export const maxText = (max: number | null) => (max === null ? tr("No limit") : String(max));

/** Who may change a group: riders.promotions, never a built-in, never an archived one. */
export function canEditGroup(group: { builtIn: boolean; status: string }, can: (permission: string) => boolean): boolean {
  return can("riders.promotions") && !group.builtIn && group.status === "active";
}
