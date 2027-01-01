import { MARKETS, formatMoney as formatMarketMoney, market, marketOfZone, zoneById, type MarketId } from "../markets/markets.ts";
import { completePickupPay, convertPickupPay, defaultPickupPay, diffPickupPay, riderPickupFee, validatePickupPay, withDriverSide, type PickupPay } from "./pickupPay.ts";
import { defaultFreeWaitMin } from "../config/zoneDefaults.ts";
import { cleanPoints, curveIssue, curvePeak, type CurvePoint, type SurgeCurve } from "./surgeCurve.ts";
import { PICKUP_LOCK, pickupLockProblem, type PickupLockState } from "./pickupLock.ts";
import { tr } from "../i18n/core.ts";
import { appFeeHalfUp, baseMinorOf, convertSteps, resultLines, sameSteps, splitRidePart, STEPS_CONTRACT, validateSteps, type CommissionStep } from "./commissionSteps.ts";
import { DEFAULT_CLEANING_CLAIMS, cleaningClaimsIssue, type CleaningClaims } from "./cleaningClaims.ts";
import { isHidden } from "../dispatch/hiddenSettings.ts";

/**
 * Prices, fees, surge settings, commission and driver pickup pay, one full set per zone.
 * Amounts are in the zone's own currency, as major units (kr, €, DT), VAT included.
 * Edits stay in a local draft until an admin publishes them as a new revision.
 */

export type CategoryDef = {
  id: string;
  label: string;
  /** Short line riders see under the name in the app (English; the demo's own text). */
  line: string;
  /** Owner 2026-10-27 (contract v0.7.1): the sub-line the admin writes per app language; the rider app shows it. */
  lines?: CategoryLines;
  seats: number;
  builtIn: boolean;
  archived: { at: string; by: string; reason: string } | null;
};

export type CategoryLines = { sv: string; fr: string; en: string };

export type CategoryPrice = {
  enabled: boolean;
  base: number;
  perKm: number;
  perMin: number;
  freeWaitMin: number;
  waitPerMin: number;
  stopWaitPerMin: number;
  noShowFee: number;
  extraStopFee: number;
  /** Owner 2026-10-27 (contract v0.7.1): the ONE seat fee, only on Child Seat; every Child Seat ride includes one seat. */
  childSeatFee: number;
  minimum: number;
  maximum: number;
  appFeePct: number;
};

export type PriceField = Exclude<keyof CategoryPrice, "enabled">;

export type ZoneFees = {
  airportPickup: number;
  airportDropoff: number;
  reservationFee: number;
  cleaningFee: number;
  tollsPassThrough: boolean;
  tips: number[];
  rounding: number;
  /** v0.18.44 §67 (contract.json#sameAddress.minTripMeters): the shortest trip, straight-line metres pickup → drop-off (0 = off). */
  minTripMeters: number;
  /** v0.18.222 (contract.json#pickupLock): Set pickup circle (owner 2026-12-14): price kept, no new lookup within X m; null = an older server (read-only). */
  pickupLock?: PickupLockState | null;
  /** v0.18.259 (contract.json#cleaningClaims.setting): drivers may ask for a cleaning fee; off by default. */
  cleaningClaims?: CleaningClaims;
};

/** v0.18.44 §67: the contract's default and range for minTripMeters. */
/** Owner Q9 (v0.18.30, "Warn him but can accept booking") overrides the boss 300 m: off (0) unless the zone turns it on. */
export const MIN_TRIP_METERS = { default: 0, min: 0, max: 5000 } as const;

/** v0.18.343 (contract.json#pricing.fixedRoutePlaces): where a fixed route starts and ends; the server picks the route from them. */
export type RoutePlace = { lat: number; lng: number; radiusMeters: number };
export type FixedRoute = { id: string; from: string; to: string; categoryId: string; price: number; fromPlace?: RoutePlace; toPlace?: RoutePlace };

export type SurgeStep = { ratio: number; multiplier: number };

export type TimeWindow = { from: string; to: string };

export type SurgeProfile = {
  id: string;
  name: string;
  /** 0 = Monday … 6 = Sunday. */
  days: number[];
  windows: TimeWindow[];
  steps: SurgeStep[];
  cap: number;
  /** The fallback profile used when no other profile matches. */
  isDefault: boolean;
};

export type SmartSurge = {
  enabled: boolean;
  activeFrom: string;
  activeTo: string;
  checkEveryMin: number;
  holdMin: number;
  stopAfterMin: number;
  cooldownMin: number;
  profiles: SurgeProfile[];
};

export type ScheduledSurge = { id: string; name: string; multiplier: number; startsAt: string; endsAt: string };

/**
 * Owner 2026-10-27 (contract v0.7.1): planned surges may overlap; while both run the higher one counts, and the
 * admin is warned. The pairs that overlap, by name.
 */
export function overlappingSurges(list: readonly ScheduledSurge[]): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  list.forEach((a, i) => {
    for (const b of list.slice(i + 1)) {
      if (Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(b.startsAt) < Date.parse(a.endsAt)) out.push([a.name || "Scheduled", b.name || "Scheduled"]);
    }
  });
  return out;
}

export type ZoneBook = {
  zoneId: string;
  version: number;
  prices: Record<string, CategoryPrice>;
  fees: ZoneFees;
  routes: FixedRoute[];
  smart: SmartSurge;
  scheduled: ScheduledSurge[];
  commission: Record<string, number>;
  /**
   * J5b (contract v0.18.86, contract.json#commissionSteps): each car type's commission steps, in minor units of the
   * zone currency; [] = none (the % above is used). Edited in that car type's Commission card, never globally.
   */
  commissionSteps: Record<string, CommissionStep[]>;
  /** Driver pickup pay, paid by Movera from its commission. */
  pickupPay: PickupPay;
  /**
   * Live only (MONEY): the driver side as it was read from the server, what a publish is compared with. null = it could
   * not be read, so it is not shown, not editable and never sent. Not there in the demo.
   */
  pickupRead?: PickupPay | null;
};

export type ManualSurge = {
  multiplier: number;
  startedAt: string;
  endsAt: string;
  by: string;
  reason: string;
  /** Optional curve over the surge's time: the level moves in 5-minute steps (see surgeCurve.ts). `multiplier` is its peak. */
  curve?: SurgeCurve;
};

/** Contract v0.7.2 (owner 2026-10-28): drivers get no surge notice, so the zone keeps only its running manual surge. */
export type ZoneLive = { manual: ManualSurge | null };

export type SurgeEvent = {
  id: string;
  zoneId: string;
  /** "notify" only in logs stored before v0.7.2 (no surge notice any more); it is not shown. */
  kind: "manual-start" | "manual-stop" | "notify";
  multiplier: number;
  at: string;
  by: string;
  reason: string;
};

export type Revision = {
  rev: number;
  at: string;
  actorId: string;
  reason: string;
  zoneIds: string[];
  changes: string[];
  books: Record<string, ZoneBook>;
};

export type PricingStore = {
  version: 2;
  draftRev: number;
  categories: CategoryDef[];
  zones: Record<string, ZoneBook>;
  live: Record<string, ZoneLive>;
  /** Live only (launch fix 2026-11-20): zones the server has no published prices for (no own document, no published standard). */
  noPrices?: string[];
  /** Live only: the published version of each zone's prices the page showed; a newer one on the server stops a publish. */
  seen?: Record<string, number>;
  history: Revision[];
  surgeLog: SurgeEvent[];
};

export const SLICE_KEY = "zonePricing";
export const SLIDER_MIN = 1;
export const SLIDER_MAX = 6;
export const HIGH_SURGE = 3;
const HISTORY_LIMIT = 40;
const LOG_LIMIT = 200;
const RESTORE_DAYS = 30;

export const BUILT_IN_CATEGORIES: CategoryDef[] = [
  // The demo's own names; the live section shows the server catalog's (Movera XL, Movera Pet, owner 2026-10-27).
  // The sub-lines in sv / fr / en are the server's seed (contract.json#categoryCatalog.seedLines).
  { id: "economy", label: "Movera", line: "Everyday ride", lines: { sv: "Vardagsresa", fr: "Course du quotidien", en: "Everyday ride" }, seats: 4, builtIn: true, archived: null },
  { id: "comfort", label: "Comfort", line: "Newer cars, more room", lines: { sv: "Nyare bilar, mer plats", fr: "Voitures récentes, plus d’espace", en: "Newer cars, more room" }, seats: 4, builtIn: true, archived: null },
  { id: "premium", label: "Premium", line: "High-end cars, top drivers", lines: { sv: "Exklusiva bilar, toppförare", fr: "Voitures haut de gamme, meilleurs chauffeurs", en: "High-end cars, top drivers" }, seats: 4, builtIn: true, archived: null },
  { id: "priority", label: "Priority", line: "Faster pickup", lines: { sv: "Snabbare upphämtning", fr: "Prise en charge plus rapide", en: "Faster pickup" }, seats: 4, builtIn: true, archived: null },
  { id: "xl", label: "Movera XL", line: "Up to 6 seats", lines: { sv: "Upp till 6 platser", fr: "Jusqu’à 6 places", en: "Up to 6 seats" }, seats: 6, builtIn: true, archived: null },
  { id: "electric", label: "Electric", line: "Fully electric car", lines: { sv: "Helt eldriven bil", fr: "Véhicule 100 % électrique", en: "Fully electric car" }, seats: 4, builtIn: true, archived: null },
  { id: "pet", label: "Pet", line: "Your pet rides with you", lines: { sv: "Ditt husdjur åker med dig", fr: "Votre animal voyage avec vous", en: "Your pet rides with you" }, seats: 4, builtIn: true, archived: null },
  { id: "child_seat", label: "Child Seat", line: "Car with a baby or child seat", lines: { sv: "Bil med babystol eller barnstol", fr: "Voiture avec siège bébé ou enfant", en: "Car with a baby or child seat" }, seats: 4, builtIn: true, archived: null },
];

/** The sub-line in an app language: the admin's own text, else the demo's English line. */
export function categoryLine(category: CategoryDef, language: string): string {
  const own = category.lines?.[language as keyof CategoryLines]?.trim();
  return own || category.line;
}

/** Rows of the price table, in the order the admin reads them. */
export const PRICE_ROWS: { field: PriceField; label: string; unit: "money" | "min" | "pct"; group: string; hint?: string }[] = [
  { field: "base", label: "Base fare", unit: "money", group: "Trip", hint: "Start price of every ride" },
  { field: "perKm", label: "Price per km", unit: "money", group: "Trip" },
  { field: "perMin", label: "Price per min", unit: "money", group: "Trip" },
  { field: "freeWaitMin", label: "Free waiting at pickup", unit: "min", group: "Waiting", hint: "Also the no-show wait: then the driver can mark a no-show" },
  { field: "waitPerMin", label: "Waiting after free time, per min", unit: "money", group: "Waiting", hint: "100% goes to the driver" },
  { field: "stopWaitPerMin", label: "Waiting at a stop, per min", unit: "money", group: "Waiting" },
  { field: "noShowFee", label: "No-show fee", unit: "money", group: "Cancellation" },
  { field: "extraStopFee", label: "Extra stop fee", unit: "money", group: "Extras" },
  { field: "childSeatFee", label: "Child seat fee", unit: "money", group: "Extras", hint: "Only Child Seat: every Child Seat ride includes one seat" },
  { field: "minimum", label: "Minimum fare", unit: "money", group: "Limits" },
  { field: "maximum", label: "Maximum fare", unit: "money", group: "Limits" },
  { field: "appFeePct", label: "App fee", unit: "pct", group: "Limits", hint: "Added to the rider's price" },
];

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** How much one Swedish krona of price is worth in each market, and the natural rounding step. */
const CURRENCY: Record<MarketId, { factor: number; step: number; roundings: number[]; tips: number[] }> = {
  SE: { factor: 1, step: 1, roundings: [0.01, 1, 5, 10], tips: [10, 20, 30] },
  FR: { factor: 0.095, step: 0.05, roundings: [0.01, 0.05, 0.1, 0.5, 1], tips: [1, 2, 5] },
  TN: { factor: 0.3, step: 0.1, roundings: [0.001, 0.1, 0.5, 1], tips: [1, 2, 3] },
};

export function currencyOf(zoneId: string): MarketId {
  return marketOfZone(zoneId)?.id ?? "SE";
}

export function roundingOptions(id: MarketId): number[] {
  return CURRENCY[id].roundings;
}

export function inputStep(id: MarketId): number {
  return market(id).minorUnits === 1000 ? 0.001 : 0.01;
}

export function roundTo(value: number, step: number): number {
  if (!step) return value;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)) + 1);
  return Number((Math.round(value / step) * step).toFixed(decimals));
}

/** Format a major-unit amount in the zone's currency, with the one formatter (C-23). */
export function money(value: number, id: MarketId): string {
  return formatMarketMoney(Math.round(value * market(id).minorUnits), id);
}

/**
 * The commission card's two result lines, amounts only in major units (owner 2026-11-14: "simply write only how much in
 * amount driver get and how much movera get"; contract v0.18.88 commissionSteps.adminCalculator.rule): the driver gets
 * the price minus the commission; Movera gets the commission + the app fee as one amount.
 */
export function commissionCardLines(price: number, commissionPct: number, appFeePct: number, id: MarketId, steps: readonly CommissionStep[] = []): { driverGets: number; moveraGets: number } {
  // J5b: ONE calculation for the card's example and its calculator (commissionSteps.resultLines: the steps, or the %
  // when there are none or they are not valid yet; exact decimal half_up, contract pricing.halfUp).
  const unit = market(id).minorUnits;
  const priceMinor = Math.round(price * unit);
  const lines = resultLines({ pct: commissionPct, steps: validateSteps(steps) ? [] : steps }, priceMinor, appFeePct);
  return lines.ok ? { driverGets: lines.driverGets / unit, moveraGets: lines.moveraGets / unit } : { driverGets: price, moveraGets: 0 };
}

/** An amount in Swedish kronor in a market's own money, with the same rate and rounding the default prices use. */
export function fromSek(amountSek: number, id: MarketId): number {
  const { factor, step } = CURRENCY[id];
  return roundTo(amountSek * factor, step);
}

/** A major-unit amount rounded to the market's natural money step (1 kr, 0.05 €, 0.1 DT), like the default prices. */
export function roundMoney(value: number, id: MarketId): number {
  return roundTo(value, CURRENCY[id].step);
}

/**
 * Sanity maxima (UI-05), in Swedish kronor and converted like the default prices (about 95 € or 300 DT for
 * a 1 000 kr base fare). They are about 20 to 35 times the default Movera prices, so no real price is
 * blocked, but a typo such as 100 000 kr cannot be published.
 */
const PRICE_MAX_SEK: Record<Exclude<PriceField, "freeWaitMin" | "appFeePct">, number> = {
  base: 1_000, perKm: 100, perMin: 50, waitPerMin: 50, stopWaitPerMin: 50, noShowFee: 1_000,
  extraStopFee: 500, childSeatFee: 500, minimum: 2_000, maximum: 50_000,
};
const FEE_MAX_SEK = { airportPickup: 1_000, airportDropoff: 1_000, reservationFee: 1_000, cleaningFee: 2_000 } as const;
/** L-FEE-MAX-SMALL: the field named in the "at most" error (the same words as the fee rows of FeesPanel). */
const FEE_LABEL = { airportPickup: "Airport pickup fee", airportDropoff: "Airport drop-off fee", reservationFee: "Reservation fee", cleaningFee: "Cleaning or damage fee" } as const;
/** Owner 2026-12-16 Q12: France's own maximum, not the converted Swedish one. The server refuses more, too. */
const CLEANING_FEE_MAX_FR = 150;
const ROUTE_MAX_SEK = 20_000;
const TIP_MAX_SEK = 1_000;

/** The app fee's highest % (Pricing › Limits and the Commission card edit the same prices.<category>.appFeePct). */
export const APP_FEE_MAX_PCT = 50;

/**
 * One category's price change, the same for Pricing › Limits and the Commission card's "App fee %" field (owner
 * 2026-11-14 "Yes add app fee in same card"): both write prices.<categoryId> of the draft, so both show one value.
 */
export function patchCategoryPrice(draft: ZoneBook, categoryId: string, patch: Partial<CategoryPrice>): void {
  draft.prices[categoryId] = { ...draft.prices[categoryId]!, ...patch };
}

/** The app fee the rider pays on top of a trip price (minor units), exact decimal half_up to a whole minor unit (not float). */
export function appFeeOfMinor(priceMinor: number, appFeePct: number): number {
  return appFeeHalfUp(priceMinor, appFeePct);
}

/** Highest value a price row accepts in a market: money rows by currency, app fee 50 %, free waiting 30 min. */
export function priceMax(field: PriceField, id: MarketId): number {
  if (field === "appFeePct") return APP_FEE_MAX_PCT;
  if (field === "freeWaitMin") return 30;
  return fromSek(PRICE_MAX_SEK[field], id);
}

export function feeMax(key: keyof typeof FEE_MAX_SEK, id: MarketId): number {
  if (key === "cleaningFee" && id === "FR") return CLEANING_FEE_MAX_FR;
  return fromSek(FEE_MAX_SEK[key], id);
}

/** B5 / B10: "Cleaning or damage fee can be at most 150 €." in the panel's language. */
export function feeMaxText(key: keyof typeof FEE_MAX_SEK, currency: MarketId): string {
  return tr("{0} can be at most {1}.", [tr(FEE_LABEL[key]), `${short(feeMax(key, currency))} ${currencySymbol(currency)}`]);
}

export function routeMax(id: MarketId): number {
  return fromSek(ROUTE_MAX_SEK, id);
}

export function tipMax(id: MarketId): number {
  return fromSek(TIP_MAX_SEK, id);
}

export function currencySymbol(id: MarketId): string {
  return { SE: "kr", FR: "€", TN: "DT" }[id];
}

const SEK_BASE: Omit<CategoryPrice, "enabled"> = {
  base: 29, perKm: 12, perMin: 4, freeWaitMin: 2, waitPerMin: 5, stopWaitPerMin: 5,
  noShowFee: 50, extraStopFee: 15,
  childSeatFee: 30, minimum: 49, maximum: 1500, appFeePct: 10,
};

/** Waiting at pickup in kronor: per minute after the free wait, and the no-show fee. Other countries get the same value in local money. */
const WAIT_PER_MIN_SEK = 12.26;
const WAIT_PER_MIN_PREMIUM_SEK = 16.9;
const NO_SHOW_FEE_SEK = 65;

const CATEGORY_LIFT: Record<string, number> = { economy: 1, comfort: 1.25, premium: 1.8, priority: 1.35, xl: 1.5, electric: 1.1, pet: 1.15, child_seat: 1.2 };

const MONEY_FIELDS: PriceField[] = ["base", "perKm", "perMin", "waitPerMin", "stopWaitPerMin", "noShowFee", "extraStopFee", "childSeatFee", "minimum", "maximum"];

/** The one car type with a seat fee (owner 2026-10-27). */
export const SEAT_CATEGORY = "child_seat";

/** True when the price row applies to the category: the seat fee only on Child Seat (shown grey "—" elsewhere). */
export function rowApplies(field: PriceField, categoryId: string): boolean {
  return field !== "childSeatFee" || categoryId === SEAT_CATEGORY;
}

export function defaultCategoryPrice(categoryId: string, id: MarketId, airport = false): CategoryPrice {
  const lift = CATEGORY_LIFT[categoryId] ?? 1;
  const { factor, step } = CURRENCY[id];
  const price = { enabled: categoryId in CATEGORY_LIFT, ...SEK_BASE } as CategoryPrice;
  for (const field of MONEY_FIELDS) {
    // Owner 2026-10-27: one seat fee (15 kr), only on Child Seat; no other car type has one.
    const lifted = field === "childSeatFee" ? (categoryId === SEAT_CATEGORY ? SEK_BASE[field] * 0.5 : 0) : SEK_BASE[field] * lift;
    price[field] = roundTo(lifted * factor * (airport && (field === "base" || field === "minimum") ? 1.3 : 1), step);
  }
  // Owner Q41: the free wait is also the no-show wait; default 5 min, XL 3 min (contract.json#configDefaults.freeWaitMin).
  price.freeWaitMin = airport ? 5 : defaultFreeWaitMin(categoryId);
  // Waiting at pickup is the same in every category (Premium waits longer and costs more), and matches the driver app's waiting rules.
  const waitSek = categoryId === "premium" ? WAIT_PER_MIN_PREMIUM_SEK : WAIT_PER_MIN_SEK;
  price.waitPerMin = id === "SE" ? waitSek : roundTo(waitSek * factor, step);
  price.noShowFee = id === "SE" ? NO_SHOW_FEE_SEK : roundTo(NO_SHOW_FEE_SEK * factor, step);
  price.appFeePct = categoryId === "premium" ? 12 : 10;
  return price;
}

function defaultProfiles(): SurgeProfile[] {
  return [
    { id: "weekend-night", name: "Weekend night", days: [4, 5], windows: [{ from: "22:00", to: "05:00" }], steps: [{ ratio: 1.5, multiplier: 1.3 }, { ratio: 2, multiplier: 1.7 }, { ratio: 3, multiplier: 2.2 }], cap: 3, isDefault: false },
    { id: "rush", name: "Rush hour", days: [0, 1, 2, 3, 4], windows: [{ from: "07:00", to: "09:00" }, { from: "16:00", to: "18:00" }], steps: [{ ratio: 1.5, multiplier: 1.3 }, { ratio: 2, multiplier: 1.6 }, { ratio: 3, multiplier: 2.2 }], cap: 2.5, isDefault: false },
    { id: "night", name: "Night", days: [0, 1, 2, 3, 4, 5, 6], windows: [{ from: "22:00", to: "04:00" }], steps: [{ ratio: 1.5, multiplier: 1.2 }, { ratio: 2, multiplier: 1.5 }, { ratio: 3, multiplier: 1.8 }], cap: 2, isDefault: false },
    { id: "normal", name: "Normal", days: [0, 1, 2, 3, 4, 5, 6], windows: [{ from: "00:00", to: "00:00" }], steps: [{ ratio: 1.5, multiplier: 1.2 }, { ratio: 2, multiplier: 1.5 }, { ratio: 3, multiplier: 2 }], cap: 2.5, isDefault: true },
  ];
}

export function defaultSmartSurge(): SmartSurge {
  // Owner 2026-10-27: smart surge is OFF until the admin switches it on.
  return { enabled: false, activeFrom: "00:00", activeTo: "00:00", checkEveryMin: 1, holdMin: 3, stopAfterMin: 5, cooldownMin: 2, profiles: defaultProfiles() };
}

export function defaultZoneBook(zoneId: string, categories: readonly CategoryDef[] = BUILT_IN_CATEGORIES): ZoneBook {
  const id = currencyOf(zoneId);
  const airport = zoneById(zoneId)?.kind === "airport";
  const { factor, step, tips } = CURRENCY[id];
  return {
    zoneId,
    version: 1,
    prices: Object.fromEntries(categories.map((category) => [category.id, defaultCategoryPrice(category.id, id, airport)])),
    fees: {
      airportPickup: roundTo((airport ? 65 : 0) * factor, step),
      airportDropoff: roundTo((airport ? 30 : 0) * factor, step),
      reservationFee: roundTo(25 * factor, step),
      cleaningFee: roundTo(300 * factor, step),
      tollsPassThrough: id === "SE",
      cleaningClaims: { ...DEFAULT_CLEANING_CLAIMS },
      tips: [...tips],
      rounding: step,
      minTripMeters: MIN_TRIP_METERS.default,
      // v0.18.222: the demo book has the contract default; a live book takes what the server serves (pricing/pickupLock.ts).
      pickupLock: { meters: PICKUP_LOCK.default, source: "default", served: PICKUP_LOCK.default },
    },
    routes: [],
    smart: defaultSmartSurge(),
    scheduled: [],
    commission: Object.fromEntries(categories.map((category) => [category.id, category.id === "premium" ? 22 : 20])),
    commissionSteps: Object.fromEntries(categories.map((category) => [category.id, []])),
    pickupPay: defaultPickupPay(categories.map((category) => category.id), factor),
  };
}

export function emptyPricingStore(): PricingStore {
  return { version: 2, draftRev: 1, categories: structuredClone(BUILT_IN_CATEGORIES), zones: {}, live: {}, history: [], surgeLog: [] };
}

/** Accept whatever is stored and fill the gaps, so older or partial data still opens. */
export function normalizeStore(value: unknown): PricingStore {
  const fallback = emptyPricingStore();
  if (!value || typeof value !== "object" || (value as { version?: unknown }).version !== 2) return fallback;
  const raw = value as Partial<PricingStore>;
  const categories = Array.isArray(raw.categories) && raw.categories.length ? raw.categories : fallback.categories;
  for (const builtIn of BUILT_IN_CATEGORIES) if (!categories.some((item) => item.id === builtIn.id)) categories.push(structuredClone(builtIn));
  return {
    version: 2,
    draftRev: typeof raw.draftRev === "number" ? raw.draftRev : 1,
    categories,
    zones: raw.zones && typeof raw.zones === "object" ? raw.zones : {},
    live: raw.live && typeof raw.live === "object" ? raw.live : {},
    history: Array.isArray(raw.history) ? raw.history : [],
    surgeLog: Array.isArray(raw.surgeLog) ? raw.surgeLog : [],
    ...(Array.isArray(raw.noPrices) ? { noPrices: raw.noPrices.filter((id): id is string => typeof id === "string") } : {}),
    ...(raw.seen && typeof raw.seen === "object" ? { seen: raw.seen } : {}),
  };
}

/**
 * Launch fix 2026-11-20 (audit admin-every-control): the zones whose prices are not published, so Start surge says so
 * before the server refuses it (503 pricing_not_published, contracts/CONTRACT.md "production has no seeds"). A zone
 * has prices when its own document is published, or it uses its country's standard and that standard is published.
 * A zone that was not read (no answer), or that uses a standard that was not read, is not marked.
 */
export function unpublishedPriceZones(
  markets: readonly { id: string; zones: readonly { id: string }[] }[],
  draftOf: (id: string) => { liveVersion: number; usesStandard?: boolean } | null | undefined,
  standardId: (country: string) => string,
): string[] {
  return markets.flatMap((market) => {
    const standard = draftOf(standardId(market.id));
    return market.zones.filter((zone) => {
      const own = draftOf(zone.id);
      if (!own) return false;
      if (own.liveVersion >= 1) return false;
      // A zone on its country's standard is marked only when that standard was read and is not published.
      if (own.usesStandard) return Boolean(standard) && (standard?.liveVersion ?? 0) < 1;
      return true;
    }).map((zone) => zone.id);
  });
}

/** A zone's published book, with defaults for anything missing (new categories, older data). */
export function zoneBook(store: PricingStore, zoneId: string): ZoneBook {
  return completeBook(store.zones[zoneId] ?? defaultZoneBook(zoneId, store.categories), store.categories);
}

function completeBook(book: ZoneBook, categories: readonly CategoryDef[]): ZoneBook {
  const id = currencyOf(book.zoneId);
  const airport = zoneById(book.zoneId)?.kind === "airport";
  const fallback = defaultZoneBook(book.zoneId, categories);
  return {
    ...fallback,
    ...book,
    prices: Object.fromEntries(categories.map((category) => [category.id, withoutRetiredFields({ ...defaultCategoryPrice(category.id, id, airport), ...(book.prices?.[category.id] ?? {}) }, category.id)])),
    commission: Object.fromEntries(categories.map((category) => [category.id, book.commission?.[category.id] ?? fallback.commission[category.id] ?? 20])),
    commissionSteps: Object.fromEntries(categories.map((category) => [category.id, Array.isArray(book.commissionSteps?.[category.id]) ? book.commissionSteps[category.id] : []])),
    fees: { ...fallback.fees, ...(book.fees ?? {}) },
    smart: { ...fallback.smart, ...(book.smart ?? {}), profiles: book.smart?.profiles?.length ? book.smart.profiles : fallback.smart.profiles },
    routes: book.routes ?? [],
    scheduled: book.scheduled ?? [],
    pickupPay: completePickupPay(book.pickupPay, categories.map((category) => category.id), CURRENCY[id].factor),
  };
}

/**
 * Fields older data may still carry. The rider "Long pickup fee" is gone: drivers get pickup pay from Movera instead.
 * The rider free cancellation window and cancellation fee moved to Dispatch › Rides & stops › Rider cancel fees.
 */
const RETIRED_PRICE_FIELDS = ["longPickupFee", "cancelFee", "freeCancelMin", "babySeatFee"];

function withoutRetiredFields(price: CategoryPrice, categoryId: string): CategoryPrice {
  const copy: Record<string, unknown> = { ...price };
  for (const field of RETIRED_PRICE_FIELDS) delete copy[field];
  // Owner 2026-10-27: the seat fee exists only on Child Seat.
  if (categoryId !== SEAT_CATEGORY) copy["childSeatFee"] = 0;
  return copy as CategoryPrice;
}

export function zoneLive(store: PricingStore, zoneId: string): ZoneLive {
  const live = store.live[zoneId];
  // Older stored books may still carry notifyDrivers / lastNotifiedAt (removed in v0.7.2); only the manual surge is kept.
  return { manual: live?.manual ?? null };
}

export function activeCategories(store: PricingStore): CategoryDef[] {
  return store.categories.filter((category) => !category.archived);
}

export type Problem = { path: string; message: string };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Job 23: the zone's published cleaning fee is above the maximum (saved before it existed); it may stay as it is. */
export function keepsHighCleaningFee(book: ZoneBook, published: ZoneBook | undefined): boolean {
  return published !== undefined && book.fees.cleaningFee === published.fees.cleaningFee && book.fees.cleaningFee > feeMax("cleaningFee", currencyOf(book.zoneId));
}

/**
 * Everything that would stop a zone from being published, with where it is. `published` is the zone's loaded book: its
 * own cleaning fee above the maximum is no problem while it is not changed (the server's rule, too).
 */
export function validateZoneBook(book: ZoneBook, categories: readonly CategoryDef[], published?: ZoneBook): Problem[] {
  const problems: Problem[] = [];
  const add = (path: string, message: string) => problems.push({ path, message });
  const currency = currencyOf(book.zoneId);
  for (const category of categories.filter((item) => !item.archived)) {
    const price = book.prices[category.id];
    if (!price) continue;
    for (const row of PRICE_ROWS) {
      if (!rowApplies(row.field, category.id)) continue;
      const value = price[row.field];
      const max = priceMax(row.field, currency);
      if (!Number.isFinite(value) || value < 0) add(`prices.${category.id}.${row.field}`, `${category.label}: ${row.label} must be 0 or more.`);
      // A-O2 (owner decision): every ride starts at a real price, so a 0 base fare is refused.
      else if (row.field === "base" && value === 0) add(`prices.${category.id}.base`, `${category.label}: Base fare must be above 0.`);
      else if (value > max && row.field !== "appFeePct" && row.field !== "freeWaitMin") add(`prices.${category.id}.${row.field}`, `${category.label}: ${row.label} can be at most ${short(max)} ${currencySymbol(currency)}.`);
    }
    if (price.maximum && price.minimum > price.maximum) add(`prices.${category.id}.minimum`, `${category.label}: minimum fare is higher than the maximum fare.`);
    if (price.appFeePct > APP_FEE_MAX_PCT) add(`prices.${category.id}.appFeePct`, `${category.label}: app fee can be at most 50%.`);
    if (price.freeWaitMin > 30) add(`prices.${category.id}.freeWaitMin`, `${category.label}: free waiting can be at most 30 min.`);
    const commission = book.commission[category.id];
    if (!Number.isFinite(commission) || commission < 0 || commission > 60) add(`commission.${category.id}`, `${category.label}: commission must be between 0 and 60%.`);
    // J5b (contract.json#commissionSteps.validation): the server's 400 commission_steps_invalid, checked before saving.
    // The advisory warning (commissionSteps.warn) is never a problem: the admin may still save.
    const stepProblem = validateSteps(book.commissionSteps?.[category.id] ?? []);
    if (stepProblem) add(`commissionSteps.${category.id}${stepProblem.step === null ? "" : `.${stepProblem.step}`}`, `${category.label}: ${stepProblemText(stepProblem.problem)}`);
  }
  problems.push(...validatePickupPay(book.pickupPay, categories));
  const minTrip = book.fees.minTripMeters;
  if (!Number.isInteger(minTrip) || minTrip < MIN_TRIP_METERS.min || minTrip > MIN_TRIP_METERS.max) add("fees.minTripMeters", `Shortest trip must be whole metres from ${MIN_TRIP_METERS.min} to ${MIN_TRIP_METERS.max}.`);
  // v0.18.259: on in a currency without a maximum (TND) is refused by the server; said here before any save.
  const cleaningIssue = book.fees.cleaningClaims ? cleaningClaimsIssue(book.fees.cleaningClaims, market(currency).currency) : null;
  if (cleaningIssue) add("fees.cleaningClaims", cleaningIssue);
  const lockProblem = pickupLockProblem(book.fees.pickupLock);
  if (lockProblem) add("fees.pickupLock", lockProblem);
  for (const [key, value] of Object.entries(book.fees)) {
    if (key === "minTripMeters") continue;
    if (typeof value === "number" && (!Number.isFinite(value) || value < 0)) add(`fees.${key}`, "Fees must be 0 or more.");
    else if (key === "cleaningFee" && keepsHighCleaningFee(book, published)) continue;
    else if (key in FEE_MAX_SEK && typeof value === "number" && value > feeMax(key as keyof typeof FEE_MAX_SEK, currency)) add(`fees.${key}`, feeMaxText(key as keyof typeof FEE_MAX_SEK, currency));
  }
  if (!book.fees.tips.length || book.fees.tips.some((tip) => !Number.isFinite(tip) || tip <= 0)) add("fees.tips", "Tip presets need at least one amount above 0.");
  else if (book.fees.tips.some((tip) => tip > tipMax(currency))) add("fees.tips", `Tip presets can be at most ${short(tipMax(currency))} ${currencySymbol(currency)}.`);
  // Routes the live page does not show cannot stop a publish and are never a change (dispatch/hiddenSettings.ts).
  for (const route of isHidden("fixed-routes") ? [] : book.routes) {
    if (!route.from.trim() || !route.to.trim()) add(`routes.${route.id}`, "A fixed route needs a from and a to place.");
    if (!(route.price > 0)) add(`routes.${route.id}`, `Fixed route ${route.from} → ${route.to} needs a price above 0.`);
    else if (route.price > routeMax(currency)) add(`routes.${route.id}`, `Fixed route ${route.from} → ${route.to} can cost at most ${short(routeMax(currency))} ${currencySymbol(currency)}.`);
  }
  const smart = book.smart;
  if (!TIME.test(smart.activeFrom) || !TIME.test(smart.activeTo)) add("smart.active", "Active hours must be like 06:00.");
  for (const [key, max] of [["checkEveryMin", 15], ["holdMin", 30], ["stopAfterMin", 60], ["cooldownMin", 30]] as const) {
    if (!(smart[key] >= 1 && smart[key] <= max)) add(`smart.${key}`, `Smart surge timing must be between 1 and ${max} min.`);
  }
  if (smart.profiles.filter((profile) => profile.isDefault).length !== 1) add("smart.profiles", "Smart surge needs exactly one Normal (fallback) profile.");
  for (const profile of smart.profiles) {
    if (!profile.name.trim()) add(`smart.${profile.id}`, "Every time profile needs a name.");
    if (!profile.isDefault && !profile.days.length) add(`smart.${profile.id}`, `${profile.name}: pick at least one day.`);
    if (profile.windows.some((window) => !TIME.test(window.from) || !TIME.test(window.to))) add(`smart.${profile.id}`, `${profile.name}: times must be like 07:00.`);
    if (profile.cap < SLIDER_MIN || profile.cap > SLIDER_MAX) add(`smart.${profile.id}.cap`, `${profile.name}: cap must be between ×${SLIDER_MIN} and ×${SLIDER_MAX}.`);
    profile.steps.forEach((step, index) => {
      const before = profile.steps[index - 1];
      if (step.multiplier < SLIDER_MIN || step.multiplier > SLIDER_MAX) add(`smart.${profile.id}.steps`, `${profile.name}: surge must be between ×${SLIDER_MIN} and ×${SLIDER_MAX}.`);
      if (!(step.ratio > 0)) add(`smart.${profile.id}.steps`, `${profile.name}: each step needs a requests per driver level above 0.`);
      if (before && (step.ratio <= before.ratio || step.multiplier < before.multiplier)) add(`smart.${profile.id}.steps`, `${profile.name}: each step must have a higher level and at least the same surge as the one before.`);
      if (step.multiplier > profile.cap) add(`smart.${profile.id}.steps`, `${profile.name}: a step is above the cap ×${profile.cap}.`);
    });
  }
  for (const item of book.scheduled) {
    if (!item.startsAt || !item.endsAt || Date.parse(item.endsAt) <= Date.parse(item.startsAt)) add(`scheduled.${item.id}`, `Scheduled surge "${item.name || "untitled"}" must end after it starts.`);
    if (item.multiplier < SLIDER_MIN || item.multiplier > SLIDER_MAX) add(`scheduled.${item.id}`, "Scheduled surge must be between ×1 and ×6.");
  }
  return problems;
}

/** A price change above this share of the published value (up or down) asks "Are you sure?" first (A-O3). */
export const LARGE_PRICE_CHANGE = 0.5;

/**
 * True when a price moves more than 50 % up or down from its published value. From a published 0 any rise
 * counts as large (there is no percentage to compare against).
 */
/** A price above this many times Movera's own price for the car type is "very high" (owner 2026-10-27). */
export const VERY_HIGH_FACTOR = 3;

export function isLargePriceChange(before: number, after: number, limit = LARGE_PRICE_CHANGE): boolean {
  if (!Number.isFinite(before) || !Number.isFinite(after) || before === after) return false;
  if (before === 0) return after > 0;
  return Math.abs(after - before) / Math.abs(before) > limit;
}

function changeText(label: string, before: number, after: number, unit: string): string {
  const pct = before === 0 ? "new price" : `${after > before ? "+" : "−"}${Math.round((Math.abs(after - before) / before) * 100)}%`;
  return `${label}: ${short(before)} → ${short(after)} ${unit} (${pct})`;
}

/**
 * Price fields of a zone that change by more than 50 % from the published zone: the price table (not the
 * free waiting minutes), the zone fees and fixed routes that exist in both. New categories or routes have no
 * published value and are not listed.
 */
export function largePriceChanges(published: ZoneBook, draft: ZoneBook, categories: readonly CategoryDef[], zoneName = ""): string[] {
  const where = zoneName ? `${zoneName} · ` : "";
  const money = currencySymbol(currencyOf(draft.zoneId));
  const lines: string[] = [];
  for (const category of categories.filter((item) => !item.archived)) {
    const before = published.prices[category.id];
    const after = draft.prices[category.id];
    if (!before || !after) continue;
    const movera = defaultCategoryPrice(category.id, currencyOf(draft.zoneId), zoneById(draft.zoneId)?.kind === "airport");
    for (const row of PRICE_ROWS) {
      if (row.field === "freeWaitMin" || !rowApplies(row.field, category.id)) continue;
      if (isLargePriceChange(before[row.field], after[row.field])) lines.push(changeText(`${where}${category.label} ${row.label}`, before[row.field], after[row.field], row.unit === "pct" ? "%" : money));
      // Owner 2026-10-27: a very high price asks first too: more than 3 times Movera's own price in this market.
      else if (row.unit === "money" && movera[row.field] > 0 && after[row.field] > movera[row.field] * VERY_HIGH_FACTOR) lines.push(`${where}${category.label} ${row.label}: ${short(after[row.field])} ${money} is very high (Movera's price ${short(movera[row.field])} ${money})`);
    }
  }
  for (const [key, label] of [["airportPickup", "Airport pickup fee"], ["airportDropoff", "Airport drop-off fee"], ["reservationFee", "Reservation fee"], ["cleaningFee", "Cleaning fee"]] as const) {
    if (isLargePriceChange(published.fees[key], draft.fees[key])) lines.push(changeText(`${where}${label}`, published.fees[key], draft.fees[key], money));
  }
  for (const route of isHidden("fixed-routes") ? [] : draft.routes) {
    const before = published.routes.find((item) => item.id === route.id);
    if (before && isLargePriceChange(before.price, route.price)) lines.push(changeText(`${where}Fixed route ${route.from} → ${route.to}`, before.price, route.price, money));
  }
  // Q29: the other money settings follow the same rule: commission, driver pickup pay and surge caps.
  // Tips, raise steps, the promo cap and the driver bonus limit are per country: config/countrySettings.ts largeCountryChanges.
  for (const category of categories.filter((item) => !item.archived)) {
    const before = published.commission[category.id];
    const after = draft.commission[category.id];
    if (before !== undefined && after !== undefined && isLargePriceChange(before, after)) lines.push(changeText(`${where}${category.label} commission`, before, after, "%"));
    const pickBefore = published.pickupPay.rates[category.id];
    const pickAfter = draft.pickupPay.rates[category.id];
    if (pickBefore && pickAfter) {
      pickAfter.ranges.forEach((range, index) => {
        const old = pickBefore.ranges[index];
        if (!old || old.fromKm !== range.fromKm || old.toKm !== range.toKm) return;
        const span = `${range.fromKm}–${range.toKm ?? "+"} km`;
        if (isLargePriceChange(old.krPerKm, range.krPerKm)) lines.push(changeText(`${where}${category.label} pickup pay ${span} per km`, old.krPerKm, range.krPerKm, money));
        if (isLargePriceChange(old.krPerMinute, range.krPerMinute)) lines.push(changeText(`${where}${category.label} pickup pay ${span} per min`, old.krPerMinute, range.krPerMinute, money));
      });
      if (pickBefore.maxPerRide !== null && pickAfter.maxPerRide !== null && isLargePriceChange(pickBefore.maxPerRide, pickAfter.maxPerRide)) lines.push(changeText(`${where}${category.label} pickup pay maximum per ride`, pickBefore.maxPerRide, pickAfter.maxPerRide, money));
      for (const [side, label] of [["live", "live rides"], ["reservation", "reservations"]] as const) {
        if (isLargePriceChange(pickBefore.riderFee[side].amount, pickAfter.riderFee[side].amount)) lines.push(changeText(`${where}${category.label} rider pickup fee for ${label}`, pickBefore.riderFee[side].amount, pickAfter.riderFee[side].amount, money));
      }
    }
  }
  for (const profile of draft.smart.profiles) {
    const before = published.smart.profiles.find((item) => item.id === profile.id);
    if (before && isLargePriceChange(before.cap, profile.cap)) lines.push(changeText(`${where}Surge cap ${profile.name}`, before.cap, profile.cap, "×"));
  }
  return lines;
}

/**
 * Q28: Undo and History restore ask "Are you sure?" by the same rule as Publish: the zones the new store
 * publishes, compared with what is live now.
 */
export function largeStoreChanges(live: PricingStore, next: PricingStore): string[] {
  if (next === live || next.draftRev === live.draftRev) return [];
  const zoneIds = next.history[0]?.zoneIds ?? [];
  return zoneIds.flatMap((zoneId) => largePriceChanges(zoneBook(live, zoneId), zoneBook(next, zoneId), live.categories, zoneName(zoneId)));
}

function short(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}

/** Plain-language list of what changed between two versions of a zone. */
export function diffBooks(before: ZoneBook, after: ZoneBook, categories: readonly CategoryDef[]): string[] {
  const lines: string[] = [];
  for (const category of categories) {
    const a = before.prices[category.id];
    const b = after.prices[category.id];
    if (!a || !b) continue;
    if (a.enabled !== b.enabled) lines.push(`${category.label} turned ${b.enabled ? "on" : "off"}`);
    for (const row of PRICE_ROWS) if (a[row.field] !== b[row.field]) lines.push(`${category.label} · ${row.label} ${short(a[row.field])} → ${short(b[row.field])}`);
    if (before.commission[category.id] !== after.commission[category.id]) lines.push(`${category.label} · commission ${before.commission[category.id]}% → ${after.commission[category.id]}%`);
    if (!sameSteps(before.commissionSteps?.[category.id], after.commissionSteps?.[category.id])) lines.push(`${category.label} · commission steps: ${after.commissionSteps?.[category.id]?.length ?? 0}`);
  }
  const feeLabels: Record<string, string> = { airportPickup: "Airport pickup fee", airportDropoff: "Airport drop-off fee", reservationFee: "Reservation fee", cleaningFee: "Cleaning fee", tollsPassThrough: "Tolls added to fare", rounding: "Rounding", minTripMeters: "Shortest trip (m)" };
  for (const key of Object.keys(feeLabels) as (keyof ZoneFees)[]) {
    if (before.fees[key] !== after.fees[key]) lines.push(`${feeLabels[key]} ${String(before.fees[key])} → ${String(after.fees[key])}`);
  }
  if (before.fees.tips.join(",") !== after.fees.tips.join(",")) lines.push(`Tip presets ${before.fees.tips.join(", ")} → ${after.fees.tips.join(", ")}`);
  if (!isHidden("fixed-routes") && JSON.stringify(before.routes) !== JSON.stringify(after.routes)) lines.push(`Fixed routes: ${after.routes.length} route${after.routes.length === 1 ? "" : "s"}`);
  if (JSON.stringify(before.smart) !== JSON.stringify(after.smart)) lines.push(before.smart.enabled !== after.smart.enabled ? `Smart surge turned ${after.smart.enabled ? "on" : "off"}` : "Smart surge settings changed");
  if (JSON.stringify(before.scheduled) !== JSON.stringify(after.scheduled)) lines.push(`Scheduled surges: ${after.scheduled.length}`);
  lines.push(...diffPickupPay(before.pickupPay, after.pickupPay, categories));
  return lines;
}

function zoneName(zoneId: string): string {
  return zoneById(zoneId)?.name ?? zoneId;
}

/** Publish every changed zone draft as one new revision. */
export function publishZones(store: PricingStore, drafts: Record<string, ZoneBook>, actorId: string, reason: string, at: string): { store: PricingStore; error?: string; changes: string[] } {
  const own = (draft: ZoneBook): ZoneBook => (isHidden("fixed-routes") ? { ...draft, routes: zoneBook(store, draft.zoneId).routes } : draft);
  const changed = Object.values(drafts).map(own).filter((draft) => JSON.stringify(draft) !== JSON.stringify(zoneBook(store, draft.zoneId)));
  if (!changed.length) return { store, error: "Nothing to publish.", changes: [] };
  for (const draft of changed) {
    const problems = validateZoneBook(draft, store.categories, zoneBook(store, draft.zoneId));
    if (problems.length) return { store, error: `${zoneName(draft.zoneId)}: ${problems[0].message}`, changes: [] };
  }
  const rev = store.draftRev + 1;
  const zones = { ...store.zones };
  const books: Record<string, ZoneBook> = {};
  const changes: string[] = [];
  for (const draft of changed) {
    const before = zoneBook(store, draft.zoneId);
    const next = { ...structuredClone(draft), version: before.version + 1 };
    zones[draft.zoneId] = next;
    books[draft.zoneId] = next;
    changes.push(...diffBooks(before, next, store.categories).map((line) => `${zoneName(draft.zoneId)} · ${line}`));
  }
  const revision: Revision = { rev, at, actorId, reason, zoneIds: changed.map((draft) => draft.zoneId), changes, books };
  return { store: { ...store, draftRev: rev, zones, history: [revision, ...store.history].slice(0, HISTORY_LIMIT) }, changes };
}

/** The book a zone had right after a given revision. */
export function bookAtRevision(store: PricingStore, zoneId: string, rev: number): ZoneBook {
  const found = store.history.filter((item) => item.rev <= rev && item.books[zoneId]).sort((a, b) => b.rev - a.rev)[0];
  return completeBook(found?.books[zoneId] ?? defaultZoneBook(zoneId, store.categories), store.categories);
}

/** Put the zones of an older revision back, as a new revision. History is never rewritten. */
export function restoreRevision(store: PricingStore, rev: number, actorId: string, at: string): { store: PricingStore; error?: string } {
  const target = store.history.find((item) => item.rev === rev);
  if (!target) return { store, error: `Revision ${rev} is not in the history.` };
  const drafts = Object.fromEntries(target.zoneIds.map((zoneId) => [zoneId, { ...bookAtRevision(store, zoneId, rev), version: zoneBook(store, zoneId).version }]));
  const result = publishZones(store, drafts, actorId, `Restore revision ${rev}`, at);
  if (result.error) return { store, error: result.error === "Nothing to publish." ? "That revision is already live." : result.error };
  return { store: result.store };
}

export function undoLastPublish(store: PricingStore, actorId: string, at: string): { store: PricingStore; error?: string } {
  const [latest] = store.history;
  if (!latest) return { store, error: "Nothing to undo yet." };
  const drafts = Object.fromEntries(latest.zoneIds.map((zoneId) => [zoneId, { ...bookAtRevision(store, zoneId, latest.rev - 1), version: zoneBook(store, zoneId).version }]));
  const result = publishZones(store, drafts, actorId, `Undo revision ${latest.rev}`, at);
  return result.error ? { store, error: result.error } : { store: result.store };
}

export type CopyPart = "prices" | "fees" | "surge" | "commission" | "pickup";

/** Copy parts of one zone into another. Amounts are converted when the countries differ. */
export function copyInto(source: ZoneBook, target: ZoneBook, parts: readonly CopyPart[]): ZoneBook {
  const from = currencyOf(source.zoneId);
  const to = currencyOf(target.zoneId);
  const rate = CURRENCY[to].factor / CURRENCY[from].factor;
  const step = CURRENCY[to].step;
  const convert = (value: number) => (from === to ? value : roundTo(value * rate, step));
  const next = structuredClone(target);
  if (parts.includes("prices")) {
    next.prices = Object.fromEntries(Object.entries(source.prices).map(([id, price]) => {
      const copy = { ...price };
      for (const field of MONEY_FIELDS) copy[field] = convert(price[field]);
      return [id, copy];
    }));
    next.routes = from === to && !isHidden("fixed-routes") ? structuredClone(source.routes) : next.routes;
  }
  if (parts.includes("fees")) {
    next.fees = { ...source.fees, airportPickup: convert(source.fees.airportPickup), airportDropoff: convert(source.fees.airportDropoff), reservationFee: convert(source.fees.reservationFee), cleaningFee: convert(source.fees.cleaningFee), tips: source.fees.tips.map(convert), rounding: from === to ? source.fees.rounding : step };
  }
  if (parts.includes("surge")) {
    next.smart = structuredClone(source.smart);
    next.scheduled = structuredClone(source.scheduled).map((item) => ({ ...item, id: `${target.zoneId}-${item.id}` }));
  }
  if (parts.includes("commission")) {
    next.commission = { ...source.commission };
    // J5b (supervisor must-fix 3): Copy zones copies the steps too; another country's amounts are converted.
    const fromMinor = market(from).minorUnits;
    const toMinor = market(to).minorUnits;
    next.commissionSteps = Object.fromEntries(Object.entries(source.commissionSteps ?? {}).map(([id, steps]) => [id, from === to ? structuredClone(steps) : convertSteps(steps, fromMinor, toMinor, rate)]));
  }
  if (parts.includes("pickup")) {
    const copied = convertPickupPay(source.pickupPay, (value) => (from === to ? value : roundTo(value * rate, 0.01)));
    // MONEY: a driver side that was not read is never copied, and never copied over: only the rider's fees go.
    next.pickupPay = source.pickupRead === null || target.pickupRead === null ? withDriverSide(copied, next.pickupPay) : copied;
  }
  return next;
}

function slug(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "category";
}

export function validateCategory(store: PricingStore, input: { id?: string; label: string; line: string; lines?: CategoryLines; seats: number }): string | null {
  const label = input.label.trim();
  if (label.length < 2) return "The name needs at least 2 letters.";
  if (label.length > 24) return "Keep the name to 24 letters or fewer.";
  if (!input.line.trim()) return "Add the short line riders see under the name.";
  // Owner 2026-10-27: the admin writes the sub-line in Swedish, French and English.
  if (input.lines && (["sv", "fr", "en"] as const).some((code) => !input.lines![code].trim())) return "Write the short line in Swedish, French and English.";
  if (input.lines && (["sv", "fr", "en"] as const).some((code) => input.lines![code].trim().length > 80)) return "Keep the short line to 80 letters or fewer.";
  if (!(input.seats >= 1 && input.seats <= 8)) return "Seats must be between 1 and 8.";
  if (store.categories.some((item) => item.id !== input.id && !item.archived && item.label.toLowerCase() === label.toLowerCase())) return `A category called ${label} already exists.`;
  return null;
}

export function addCategory(store: PricingStore, input: { label: string; line: string; lines?: CategoryLines; seats: number }): { store: PricingStore; id: string; error?: string } {
  const error = validateCategory(store, input);
  if (error) return { store, id: "", error };
  let id = slug(input.label);
  while (store.categories.some((item) => item.id === id)) id = `${id}_2`;
  const category: CategoryDef = { id, label: input.label.trim(), line: input.line.trim(), ...(input.lines ? { lines: trimLines(input.lines) } : {}), seats: input.seats, builtIn: false, archived: null };
  return { store: { ...store, draftRev: store.draftRev + 1, categories: [...store.categories, category] }, id };
}

const trimLines = (lines: CategoryLines): CategoryLines => ({ sv: lines.sv.trim(), fr: lines.fr.trim(), en: lines.en.trim() });

export function editCategory(store: PricingStore, id: string, input: { label: string; line: string; lines?: CategoryLines; seats: number }): { store: PricingStore; error?: string } {
  if (!store.categories.some((item) => item.id === id)) return { store, error: "Category not found." };
  const error = validateCategory(store, { ...input, id });
  if (error) return { store, error };
  return { store: { ...store, draftRev: store.draftRev + 1, categories: store.categories.map((item) => (item.id === id ? { ...item, label: input.label.trim(), line: input.line.trim(), ...(input.lines ? { lines: trimLines(input.lines) } : {}), seats: input.seats } : item)) } };
}

export type CategoryUsage = { activeRides: number; reservations: number; vehicles: number };

export function usageBlocks(usage: CategoryUsage): string[] {
  const reasons: string[] = [];
  if (usage.activeRides) reasons.push(`${usage.activeRides} ride${usage.activeRides === 1 ? "" : "s"} in progress`);
  if (usage.reservations) reasons.push(`${usage.reservations} upcoming reservation${usage.reservations === 1 ? "" : "s"}`);
  if (usage.vehicles) reasons.push(`${usage.vehicles} vehicle${usage.vehicles === 1 ? "" : "s"} registered in it`);
  return reasons;
}

/** Deleting archives first; it is blocked while anything still uses the category. */
export function archiveCategory(store: PricingStore, id: string, usage: CategoryUsage, actorId: string, reason: string, at: string): { store: PricingStore; error?: string } {
  const category = store.categories.find((item) => item.id === id);
  if (!category) return { store, error: "Category not found." };
  if (category.archived) return { store, error: `${category.label} is already deleted.` };
  const blocks = usageBlocks(usage);
  if (blocks.length) return { store, error: `${category.label} is still in use: ${blocks.join(", ")}.` };
  if (activeCategories(store).length <= 1) return { store, error: "Keep at least one category." };
  return { store: { ...store, draftRev: store.draftRev + 1, categories: store.categories.map((item) => (item.id === id ? { ...item, archived: { at, by: actorId, reason } } : item)) } };
}

export function restoreDeadline(category: CategoryDef): number | null {
  return category.archived ? Date.parse(category.archived.at) + RESTORE_DAYS * 86_400_000 : null;
}

export function restoreCategory(store: PricingStore, id: string, now: number): { store: PricingStore; error?: string } {
  const category = store.categories.find((item) => item.id === id);
  if (!category?.archived) return { store, error: "Category is not deleted." };
  if ((restoreDeadline(category) ?? 0) < now) return { store, error: `${category.label} was deleted more than ${RESTORE_DAYS} days ago and cannot be restored.` };
  return { store: { ...store, draftRev: store.draftRev + 1, categories: store.categories.map((item) => (item.id === id ? { ...item, archived: null } : item)) } };
}

export function startManualSurge(store: PricingStore, zoneId: string, multiplier: number, minutes: number, actorId: string, reason: string, at: string, points?: readonly CurvePoint[]): { store: PricingStore; error?: string } {
  if (!(multiplier >= SLIDER_MIN && multiplier <= SLIDER_MAX)) return { store, error: `Surge must be between ×${SLIDER_MIN} and ×${SLIDER_MAX}.` };
  if (!(minutes >= 5 && minutes <= 720)) return { store, error: "A manual surge lasts between 5 min and 12 h." };
  if (store.noPrices?.includes(zoneId)) return { store, error: "Publish prices for this zone first." };
  const live = zoneLive(store, zoneId);
  const endsAt = new Date(Date.parse(at) + minutes * 60_000).toISOString();
  let curve: SurgeCurve | undefined;
  if (points?.length) {
    const clean = cleanPoints(points, minutes, SLIDER_MAX);
    const issue = curveIssue(clean, minutes, SLIDER_MAX);
    if (issue) return { store, error: issue };
    if (curvePeak(clean) <= 1) return { store, error: "Move at least one point above ×1.0." };
    curve = { startAt: at, endAt: endsAt, points: clean };
  }
  const manual: ManualSurge = { multiplier: roundTo(curve ? curvePeak(curve.points) : multiplier, 0.1), startedAt: at, endsAt, by: actorId, reason, ...(curve ? { curve } : {}) };
  const event: SurgeEvent = { id: `${zoneId}-${at}-start`, zoneId, kind: "manual-start", multiplier: manual.multiplier, at, by: actorId, reason };
  return {
    store: {
      ...store,
      draftRev: store.draftRev + 1,
      live: { ...store.live, [zoneId]: { ...live, manual } },
      surgeLog: [event, ...store.surgeLog].slice(0, LOG_LIMIT),
    },
  };
}

export function stopManualSurges(store: PricingStore, zoneIds: readonly string[], actorId: string, reason: string, at: string): { store: PricingStore; error?: string; stopped: string[] } {
  const stopped = zoneIds.filter((zoneId) => zoneLive(store, zoneId).manual && Date.parse(zoneLive(store, zoneId).manual!.endsAt) > Date.parse(at));
  if (!stopped.length) return { store, error: "No manual surge is running.", stopped };
  const live = { ...store.live };
  const events: SurgeEvent[] = [];
  for (const zoneId of stopped) {
    const current = zoneLive(store, zoneId);
    events.push({ id: `${zoneId}-${at}-stop`, zoneId, kind: "manual-stop", multiplier: current.manual!.multiplier, at, by: actorId, reason });
    live[zoneId] = { ...current, manual: null };
  }
  return { store: { ...store, draftRev: store.draftRev + 1, live, surgeLog: [...events, ...store.surgeLog].slice(0, LOG_LIMIT) }, stopped };
}

export type QuoteInput = {
  categoryId: string;
  km: number;
  minutes: number;
  waitMin: number;
  stops: number;
  stopWaitMin: number;
  airportPickup: boolean;
  airportDropoff: boolean;
  reservation: boolean;
  surge: number;
  fixedRouteId?: string | null;
};

export type QuoteLine = { label: string; amount: number; kind: "trip" | "surge" | "limit" | "extra" | "fee" | "rounding" };

export type Quote = {
  lines: QuoteLine[]; total: number; appFee: number; driverGets: number; moveraGets: number; error?: string;
  /** J5b: the commission step used (index from 0), null = the % commission (no steps). */
  commissionStep?: number | null;
};

/** What the rider pays for one ride, line by line, and how it splits between driver and Movera. */
export function quoteRide(book: ZoneBook, input: QuoteInput): Quote {
  const price = book.prices[input.categoryId];
  if (!price) return { lines: [], total: 0, appFee: 0, driverGets: 0, moveraGets: 0, error: "Unknown category." };
  if (!price.enabled) return { lines: [], total: 0, appFee: 0, driverGets: 0, moveraGets: 0, error: "This category is off in this zone." };
  const lines: QuoteLine[] = [];
  const route = input.fixedRouteId ? book.routes.find((item) => item.id === input.fixedRouteId && item.categoryId === input.categoryId) : null;
  let ride: number;
  if (route) {
    ride = route.price;
    lines.push({ label: `Fixed price ${route.from} → ${route.to}`, amount: route.price, kind: "trip" });
  } else {
    const distance = price.perKm * input.km;
    const time = price.perMin * input.minutes;
    lines.push({ label: "Base fare", amount: price.base, kind: "trip" });
    lines.push({ label: `${input.km} km × ${short(price.perKm)}`, amount: distance, kind: "trip" });
    lines.push({ label: `${input.minutes} min × ${short(price.perMin)}`, amount: time, kind: "trip" });
    ride = price.base + distance + time;
    const surge = Math.min(Math.max(input.surge, 1), SLIDER_MAX);
    if (surge > 1) {
      const extra = ride * (surge - 1);
      lines.push({ label: `Surge ×${surge.toFixed(1)}`, amount: extra, kind: "surge" });
      ride += extra;
    }
    if (ride < price.minimum) {
      lines.push({ label: "Raised to minimum fare", amount: price.minimum - ride, kind: "limit" });
      ride = price.minimum;
    }
    if (price.maximum > 0 && ride > price.maximum) {
      lines.push({ label: "Capped at maximum fare", amount: price.maximum - ride, kind: "limit" });
      ride = price.maximum;
    }
  }
  let extras = 0;
  const extra = (label: string, amount: number, kind: QuoteLine["kind"] = "extra") => {
    if (amount <= 0) return;
    lines.push({ label, amount, kind });
    extras += amount;
  };
  const paidWait = Math.max(0, input.waitMin - price.freeWaitMin);
  extra(`Waiting ${paidWait} min after ${price.freeWaitMin} free`, paidWait * price.waitPerMin);
  extra(`${input.stops} extra stop${input.stops === 1 ? "" : "s"}`, input.stops * price.extraStopFee);
  extra(`Waiting at stops ${input.stopWaitMin} min`, input.stopWaitMin * price.stopWaitPerMin);
  // Owner 2026-10-27: every Child Seat ride includes one seat; its fee is added once (no other car type has one).
  if (input.categoryId === SEAT_CATEGORY) extra("Child seat", price.childSeatFee);
  if (input.airportPickup) extra("Airport pickup", book.fees.airportPickup, "fee");
  if (input.airportDropoff) extra("Airport drop-off", book.fees.airportDropoff, "fee");
  if (input.reservation) extra("Reservation", book.fees.reservationFee, "fee");
  const beforeFee = ride + extras;
  const appFee = beforeFee * (price.appFeePct / 100);
  if (appFee > 0) lines.push({ label: `App fee ${short(price.appFeePct)}%`, amount: appFee, kind: "fee" });
  // Pricing › Pickup pay: the rider's fixed pickup fee (live rides or reservations). Like the app fee it goes to
  // Movera, not into the driver's share: Movera pays the driver's pickup pay out of it.
  const pickupFee = riderPickupFee(book.pickupPay, input.categoryId, input.reservation);
  if (pickupFee > 0) lines.push({ label: "Pickup fee", amount: pickupFee, kind: "fee" });
  // C-24 / Q36: exact per currency. Every amount is a whole minor unit (öre, cent: 2 decimals; millime: 3),
  // the lines add up to the total (a "Rounding" line shows the price rounding), and driver + Movera = total.
  const unit = market(currencyOf(book.zoneId)).minorUnits;
  const minor = (value: number) => Math.round(value * unit);
  const totalMinor = minor(roundTo(beforeFee + appFee + pickupFee, book.fees.rounding));
  const exact = lines.map((line) => ({ ...line, amount: minor(line.amount) / unit }));
  const linesMinor = exact.reduce((sum, line) => sum + minor(line.amount), 0);
  if (linesMinor !== totalMinor) exact.push({ label: "Rounding", amount: (totalMinor - linesMinor) / unit, kind: "rounding" });
  // Owner 2026-10-27 (contract.json#pricing.moneySplit): waiting at pickup and at stops is 100 % the driver's, no commission.
  const pickupWait = paidWait * price.waitPerMin;
  const stopWait = input.stopWaitMin * price.stopWaitPerMin;
  // J5b (contract.json#commissionSteps.where): the step picked by the exact commission base, the shared function.
  const rideSplit = splitRidePart({ pct: book.commission[input.categoryId] ?? 0, steps: book.commissionSteps?.[input.categoryId] ?? [] }, baseMinorOf(beforeFee - pickupWait - stopWait, unit));
  const driverMinor = Math.max(0, Math.min(totalMinor, rideSplit.driverRidePart + minor(pickupWait) + minor(stopWait)));
  return { lines: exact, total: totalMinor / unit, appFee: minor(appFee) / unit, driverGets: driverMinor / unit, moveraGets: (totalMinor - driverMinor) / unit, commissionStep: rideSplit.step };
}

export function marketZoneIdsFor(id: MarketId): string[] {
  return MARKETS.find((item) => item.id === id)?.zones.map((zone) => zone.id) ?? [];
}

/** J5b: the contract's English text of a commission-step problem (the panel translates it; contract.json#commissionSteps.texts.errors). */
export function stepProblemText(problem: keyof typeof STEPS_CONTRACT.texts.errors): string {
  return STEPS_CONTRACT.texts.errors[problem].en.replace("{max}", String(STEPS_CONTRACT.validation.maxSteps));
}

/** Launch fix 2026-11-20: the reason Start surge is off, shown under the button (not only on hover). */
export function surgeStartNote(error: string | undefined, multiplier: number): string {
  return error && multiplier > 1 ? error : "";
}
