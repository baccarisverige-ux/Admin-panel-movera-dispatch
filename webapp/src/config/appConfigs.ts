import { searchingSheetOf } from "../dispatch/searchingSheet.ts";
import { busyLabelOf } from "../dispatch/busyLabel.ts";
import { topRatedRowOf, walkToPickupOf } from "../dispatch/walkTopRated.ts";
import { cardPaymentsOf } from "../dispatch/cardPayments.ts";
import { cardDebtRetryOf } from "../dispatch/cardDebtRetry.ts";
import { marketOfZone, type MarketId } from "../markets/markets.ts";
import { liveLocationOf } from "../dispatch/rules/liveLocation.ts";
import { raiseCap } from "../dispatch/rules.ts";
import { fromMajor, type CurrencyCode, type Money } from "../domain/money.ts";
import { activeCategories, normalizeStore, zoneBook, type PricingStore } from "../pricing/zonePricing.ts";
import type { PickupRate } from "../pricing/pickupPay.ts";
import { validSamePoint } from "../dispatch/offerRules.ts";
import { liveCountry, liveRules, normalizeDispatchBook, type DispatchBook, type RideTypeId, type ZoneDispatch } from "../dispatch/rules.ts";
import { radarRuleFor, radarZonesOf } from "../dispatch/radarZones.ts";
import { completeEarlyEnd } from "../dispatch/rules.ts";
import { feeRow, type CancelFeeKind, type CancelFeeRow, type CancelFeeTable } from "../dispatch/cancelFees.ts";
import { LANGS, reasonText, type CancelReason, type LangId, type WaitOverride } from "../dispatch/offers.ts";
import { destinationModeForDriverApp, nextTripsForDriverApp } from "../dispatch/tripRules.ts";
import { advanceConfigClock, effectiveValue, normalizeConfig, type AppId, type AppUpdate, type ConfigBook } from "./book.ts";
import { normalizeFinanceBook, paymentPolicy, type FinanceBook } from "../payments/finance.ts";
import { PAYMENT_METHODS } from "../payments/book.ts";
import { normalizeReservationBook, type ReservationBook } from "../reservations/book.ts";
import { driverAppTexts, normalizeDriverTextBook, type DriverTextBook } from "../content/driverTexts.ts";
import { driverAppNotices, normalizeDriverNoticeBook, type DriverNoticeBook } from "../messages/driverNotices.ts";
import { normalizeRideCheckSettings, type RideCheckSettings } from "../safety/rideCheckSettings.ts";
import { seedZones } from "../zones/releases.ts";
import { APP_LANGUAGES, CONFIG_DEFAULTS, countryDefaults, ZONE_PAYMENT_METHODS, zonePaymentMethodOf, type ZonePaymentMethod } from "./zoneDefaults.ts";
import { countrySettingsOf, normalizeCountrySettingsBook, type AmountOption, type CountrySettingsBook } from "./countrySettings.ts";
import { silentPart } from "../dispatch/silent.ts";

/**
 * The two per-zone config documents of contracts/CONTRACT.md §6, RiderAppConfig and DriverAppConfig, built from the
 * live (published) admin state. Money is { amountMinor, currency } in the currency's ISO 4217 exponent (SEK/EUR 2,
 * TND 3); cancel fees are FeeRule per Pricing category id. Pure functions: same state in, same document out.
 * The legacy dispatch rules file (dispatch/rules.ts rulesFile) is separate and unchanged.
 *
 * Keys beyond the contract sample are additive ("unknown keys are ignored"): pickupPay.byCategory,
 * cancelCheck, sourceRevisions, and a few on/off switches next to the numbers they gate.
 *
 * Contract v0.4.0 per-zone fields (and v0.4.1 reservations) come from the admin settings: languages, tips, raiseSteps, promoCap, paymentMethods and
 * the driver bonus limit from the country settings (Pricing and Settings, countrySettings.ts); booking.maxStops,
 * booking.maxPickupMoveMeters, offers.autoOffline.missedExclusive and the no-show fee share from Dispatch; waiting per
 * category from Pricing. Only the fixed values (driverBonus.hardMax, the 100 % waiting share) are CONFIG_DEFAULTS.
 */

/** contract §6 FeeRule. fixed: value in minor units. percent: value 0–100 of the fare. */
export type FeeRule = { freeMin: number; type: "fixed" | "percent"; value: number; min: Money | null; max: Money | null };

/** Everything the documents are made from. Each part is the stored slice; missing parts fall back to the app's defaults. */
export type AppConfigState = {
  dispatch: DispatchBook;
  pricing: PricingStore;
  config: ConfigBook;
  finance: FinanceBook;
  reservations: ReservationBook;
  driverTexts: DriverTextBook;
  driverNotices: DriverNoticeBook;
  rideCheck: RideCheckSettings;
  countrySettings: CountrySettingsBook;
  /** Used for publishedAt when nothing was ever published, and for timed feature overrides. */
  now: string;
  /** Language of the rider document's cancel reason titles. */
  riderLang: LangId;
};

/** Normalises raw slices (as useSlice returns them; null or missing = never saved) into an AppConfigState. */
export function appConfigState(raw: Partial<Record<Exclude<keyof AppConfigState, "now" | "riderLang">, unknown>> & { now: string; riderLang?: LangId }): AppConfigState {
  return {
    dispatch: normalizeDispatchBook(raw.dispatch),
    pricing: normalizeStore(raw.pricing),
    // Scheduled config publications that are due by `now` count as live, like the Config page applies them.
    config: advanceConfigClock(normalizeConfig((raw.config ?? null) as Partial<ConfigBook> | null), raw.now),
    finance: normalizeFinanceBook(raw.finance),
    reservations: normalizeReservationBook(raw.reservations),
    driverTexts: normalizeDriverTextBook(raw.driverTexts),
    driverNotices: normalizeDriverNoticeBook(raw.driverNotices),
    rideCheck: normalizeRideCheckSettings(raw.rideCheck),
    countrySettings: normalizeCountrySettingsBook(raw.countrySettings),
    now: raw.now,
    riderLang: raw.riderLang ?? "en",
  };
}

/* ---------- money and fee rules ---------- */

function zoneMarket(zoneId: string) {
  const found = marketOfZone(zoneId);
  if (!found) throw new RangeError(`Unknown zone ${zoneId}`);
  return found;
}

/** A stored major-unit amount (kr, €, DT) as wire Money. */
function wire(major: number, currency: CurrencyCode): Money {
  return fromMajor(major, currency);
}

/** One admin cancel-fee row (major units) as a contract FeeRule (minor units). min/max only count for a percent fee. */
export function feeRuleOf(row: CancelFeeRow, currency: CurrencyCode): FeeRule {
  if (row.type === "fixed") return { freeMin: row.freeMin, type: "fixed", value: wire(row.value, currency).amountMinor, min: null, max: null };
  return { freeMin: row.freeMin, type: "percent", value: row.value, min: row.min === null ? null : wire(row.min, currency), max: row.max === null ? null : wire(row.max, currency) };
}

function feeRules(table: CancelFeeTable, categoryIds: readonly string[], currency: CurrencyCode): Record<string, FeeRule> {
  return Object.fromEntries(categoryIds.map((id) => [id, feeRuleOf(feeRow(table, id), currency)]));
}

/**
 * The rider cancel fee a FeeRule gives (contracts/fixtures/cancel_fees.json). Live: free while minutesSinceAccept < freeMin.
 * Reservation: free while minutesBeforePickup >= freeMin. Else fixed value, or percent of the fare rounded half-up to a
 * whole minor unit, then clamped to min/max.
 */
export function feeFor(rule: FeeRule, fare: Money, kind: CancelFeeKind, minutes: number): Money {
  const free = kind === "live" ? minutes < rule.freeMin : minutes >= rule.freeMin;
  if (free) return { amountMinor: 0, currency: fare.currency };
  if (rule.type === "fixed") return { amountMinor: Math.max(0, rule.value), currency: fare.currency };
  let amount = Math.round((Math.max(0, fare.amountMinor) * rule.value) / 100);
  if (rule.min) amount = Math.max(amount, rule.min.amountMinor);
  if (rule.max) amount = Math.min(amount, rule.max.amountMinor);
  return { amountMinor: Math.max(0, amount), currency: fare.currency };
}

/* ---------- shared parts ---------- */

type Common = ReturnType<typeof common>;

function common(zoneId: string, state: AppConfigState) {
  const info = zoneMarket(zoneId);
  const currency = info.currency;
  const zone = liveRules(state.dispatch, zoneId);
  const country = liveCountry(state.dispatch, info.id);
  const pricing = zoneBook(state.pricing, zoneId);
  const categories = activeCategories(state.pricing).filter((category) => pricing.prices[category.id]?.enabled);
  const categoryIds = categories.map((category) => category.id);
  const config = state.config.published;
  const settings = countrySettingsOf(state.countrySettings, info.id);
  return { info, currency, zone, country, pricing, categories, categoryIds, config, settings };
}

function sourceRevisions(state: AppConfigState) {
  return {
    dispatch: state.dispatch.draftRev,
    pricing: state.pricing.draftRev,
    config: state.config.rev,
    finance: state.finance.draftRev,
    reservations: state.reservations.draftRev,
    rideCheck: state.rideCheck.draftRev,
    driverTexts: state.driverTexts.draftRev,
    driverNotices: state.driverNotices.draftRev,
    countrySettings: state.countrySettings.draftRev,
  };
}

/** Sum of the source revisions: each only goes up, so the document version only goes up. */
function versionOf(revisions: Record<string, number>): number {
  return Object.values(revisions).reduce((sum, rev) => sum + rev, 0);
}

/** The newest publish of any source, else `now`. */
function publishedAtOf(state: AppConfigState): string {
  const times = [
    ...state.dispatch.versions.map((item) => item.at),
    ...state.config.publications.map((item) => item.at),
    ...state.pricing.history.map((item) => item.at),
  ].filter((at) => typeof at === "string" && !Number.isNaN(Date.parse(at)));
  if (!times.length) return state.now;
  return new Date(Math.max(...times.map((at) => Date.parse(at)))).toISOString().replace(/\.000Z$/, "Z");
}

function header(zoneId: string, state: AppConfigState, base: Common) {
  const revisions = sourceRevisions(state);
  return { version: versionOf(revisions), publishedAt: publishedAtOf(state), zoneId, currency: base.currency, timeZone: base.info.timeZone, country: base.info.id, languages: languages(base) };
}

/** Owner Q48/Q49: en / fr / sv in every app; the country's default for the rider, driver and admin apps (Settings › Languages). */
function languages(base: Common) {
  return { available: [...APP_LANGUAGES], default: { ...base.settings.languages } };
}

/** Tips and raise-offer steps of the country (owner Q5/Q6, Pricing › Tips & limits), in the admin's order; a deactivated one has enabled: false. */
function amountOptions(list: readonly AmountOption[], currency: CurrencyCode) {
  return list.map((item) => ({ amount: wire(item.amount, currency), enabled: item.enabled }));
}

/** Q17: the limit is the Pricing setting; the hard max is fixed per country (contract.json#configDefaults). */
function driverBonus(base: Common) {
  const hardMax = countryDefaults(base.info.id).driverBonus.hardMax;
  const limit = wire(base.settings.driverBonusLimit, base.currency);
  return { defaultLimit: limit.amountMinor > hardMax.amountMinor ? { ...hardMax } : limit, hardMax: { ...hardMax } };
}

/** v0.18.30 (owner Q9): the zone's "Shortest ride (m)", the default for rules saved before it existed. */
function samePointWarnMeters(zone: ZoneDispatch): number {
  return validSamePoint(zone.samePoint?.warnMeters) ?? CONFIG_DEFAULTS.samePointWarnMeters;
}

/** v0.18.115 BQ-V21 (owner: admin on/off per zone, default on): the rider's approximate pickup entrance chips. */
function pickupSpots(zone: ZoneDispatch): { on: boolean } {
  return { on: typeof zone.pickupSpots?.on === "boolean" ? zone.pickupSpots.on : CONFIG_DEFAULTS.pickupSpotsOn };
}

/**
 * v0.18.116 BQ-S10 (owner: admin on/off per zone, default on): riders can share a live trip link. The zone's Dispatch ›
 * Safety switch decides; the old book-wide Config switch is read-only and decides nothing.
 */
function shareTrip(zone: ZoneDispatch): { on: boolean } {
  return { on: typeof zone.shareTrip?.on === "boolean" ? zone.shareTrip.on : CONFIG_DEFAULTS.shareTripOn };
}

/** v0.18.158 (contract.json#crashCatcher.setting): whether this app sends crash reports in the zone (missing = on). */
export function crashReportsOf(zone: ZoneDispatch, app: "rider" | "driver"): { on: boolean } {
  const own = zone.crashReports?.[app];
  return { on: typeof own === "boolean" ? own : CONFIG_DEFAULTS.crashReportsOn };
}

/** Q39/Q40: max stops and the pickup move limit after accept, from the zone's live Dispatch rules. */
function booking(base: Common) {
  return { maxStops: base.zone.stops.on ? base.zone.stops.max : 0, maxPickupMoveMeters: base.zone.pickupMove.maxMeters, samePointWarnMeters: samePointWarnMeters(base.zone) };
}

/** v0.7.1/v0.7.2 contract sample: the sub-line goes to the rider app as { sv, fr, en } (contract.json#categoryCatalog). */
function catalog(base: Common) {
  return { categories: base.categories.map((category, index) => ({ id: category.id, label: category.label, seats: category.seats, sort: index + 1, line: category.lines ?? { sv: category.line, fr: category.line, en: category.line } })) };
}

/** The config page's override context for a market zone: its shape id ("op-norrmalm") and market ("SE-STO"). */
function featureContext(zoneId: string, country: MarketId, app: AppId, now: string) {
  const shapes = seedZones();
  const shape = shapes.find((item) => item.marketZoneId === zoneId);
  const service = shapes.find((item) => item.kind === "service" && item.country === country);
  return { market: service ? `${country}-${service.code}` : country, zoneId: shape?.id ?? zoneId, app, nowIso: now };
}

function switchOn(base: Common, app: AppId, id: string): boolean {
  return base.config.switches.find((item) => item.app === app && item.id === id)?.on ?? true;
}

function featureOn(base: Common, key: "reservations" | "wallet", zoneId: string, app: AppId, now: string): boolean {
  return effectiveValue(base.config, key, featureContext(zoneId, base.info.id, app, now)).value === "on";
}

/**
 * One flag per app (contract §5), owned by Dispatch › Reservations (Q26, X18). The old Settings switches
 * (Scheduled rides, Book later, Reservations row, per-zone Reservations) are read-only and no longer decide it.
 */
function scheduledRides(base: Common): boolean {
  return base.zone.reservation.on;
}

/** Owner Q41/Q42: no-show is allowed once the category's free wait (Pricing) is over; the waiting fee per minute starts then. */
function waitingFor(base: Common, categoryId: string) {
  const price = base.pricing.prices[categoryId];
  return { freeWaitMin: price.freeWaitMin, perMin: wire(price.waitPerMin, base.currency), noShowAfterMin: price.freeWaitMin, noShowFee: wire(price.noShowFee, base.currency) };
}

/** The category whose terms are the zone's headline terms: Economy, else the first in the catalog. */
function headlineCategory(base: Common): string | null {
  return base.categoryIds.includes("economy") ? "economy" : base.categoryIds[0] ?? null;
}

function waiting(base: Common) {
  const head = headlineCategory(base);
  const top = head ? waitingFor(base, head) : { freeWaitMin: 0, perMin: wire(0, base.currency), noShowAfterMin: 0, noShowFee: wire(0, base.currency) };
  return { ...top, byCategory: Object.fromEntries(base.categoryIds.map((id) => [id, waitingFor(base, id)])) };
}

/**
 * The extra waiting rules (far pickup, ride types) and v0.18.8 (G6) the free wait at each stop (Dispatch › Rides ›
 * Stops, 0 while stops are off). The server enforces them from the driver document and copies them to the rider one.
 */
function waitingRules(base: Common, state: AppConfigState) {
  const { zone, currency } = base;
  return {
    farPickup: { on: zone.pickupWait.farPickupOn, km: zone.pickupWait.farPickupKm, ...waitOverride(zone.pickupWait.farPickup, currency) },
    rideTypes: {
      scheduled: { on: zone.pickupWait.rideTypes.scheduled.on, ...waitOverride({ ...zone.pickupWait.rideTypes.scheduled, freeWaitMin: state.reservations.currentPolicy.includedWaitingMinutes }, currency) },
      airport: { on: zone.pickupWait.rideTypes.airport.on, ...waitOverride(zone.pickupWait.rideTypes.airport, currency) },
      event: { on: zone.pickupWait.rideTypes.event.on, ...waitOverride(zone.pickupWait.rideTypes.event, currency) },
    },
    stopFreeWaitMin: zone.stops.on ? zone.stops.freeWaitMin : 0,
  };
}

function waitOverride(rule: WaitOverride, currency: CurrencyCode) {
  return { freeWaitMin: rule.freeWaitMin, perMin: rule.perMin === null ? null : wire(rule.perMin, currency), noShowAfterMin: rule.noShowAfterMin, noShowFee: rule.noShowFee === null ? null : wire(rule.noShowFee, currency) };
}

function cancelFees(base: Common) {
  return {
    live: feeRules(base.zone.riderCancel.fees, base.categoryIds, base.currency),
    reservation: feeRules(base.zone.reservation.riderFees, base.categoryIds, base.currency),
  };
}

/** DriverAppConfig.cancelFees (v0.8.0): the tables plus the driver's share of a rider's cancel fee (Dispatch, per zone). */
function driverCancelFees(base: Common) {
  return { ...cancelFees(base), driverSharePct: base.zone.riderCancel.driverSharePct ?? 100, earlyEnd: completeEarlyEnd(base.zone.riderCancel.earlyEnd) };
}

function rideCheck(base: Common, state: AppConfigState) {
  const rules = base.zone.rideCheck;
  return {
    // v0.18.9 (G7, contract.json#onTrip.rideCheck.settings): the server's per-zone ride check (stopMinutes, offRouteKm too).
    on: rules.on, endFarMeters: rules.endFarMeters, noAnswerSeconds: rules.noAnswerSeconds, repeatMinutes: rules.repeatMinutes, noAnswerAlarm: rules.noAnswerAlarm,
    // v0.18.100 (BQ-V37): the server's scan cadence, per zone.
    scanEverySeconds: rules.scanEverySeconds,
    stopMinutes: rules.stopMinutes ?? state.rideCheck.longStopMinutes,
    offRouteKm: rules.routeKm,
    // v0.18.233 (job 32): the row switches the server and both apps read. No crash switch: that check is not active yet.
    farCheckOn: rules.farCheckOn, stopCheckOn: rules.stopCheckOn, routeCheckOn: rules.routeCheckOn, longerCheckOn: rules.longerCheckOn, longerPct: rules.longerPct,
  };
}

/** v0.18.9 (G7, contract.json#onTrip.routeChange): Dispatch › Rides › Stops, per zone; off while stops are off. */
function routeChange(base: Common) {
  const stops = base.zone.stops;
  return { on: stops.on && stops.changeDuring, driverCanRefuse: stops.driverCanRefuse, answerSeconds: stops.answerSeconds, beforePickup: stops.beforePickup, fixedPriceTrips: stops.fixedPriceTrips };
}

function semver(value: string): number[] {
  return value.split(".").map((part) => Number.parseInt(part, 10) || 0);
}

function higher(a: string, b: string): string {
  const x = semver(a);
  const y = semver(b);
  for (let index = 0; index < Math.max(x.length, y.length); index += 1) {
    if ((x[index] ?? 0) !== (y[index] ?? 0)) return (x[index] ?? 0) > (y[index] ?? 0) ? a : b;
  }
  return a;
}

/** Top level: the highest minimum and latest over the platforms that have an update rule on; byPlatform has each. */
function appUpdate(base: Common, app: AppId) {
  const rows = base.config.updates.filter((item) => item.app === app);
  const on = rows.filter((item) => item.enabled);
  const pick = (key: "minimumVersion" | "latestVersion") => (on.length ? on : rows).map((item) => item[key]).reduce(higher, "0.0.0");
  const one = (item: AppUpdate) => ({ enabled: item.enabled, minimumVersion: item.minimumVersion, latestVersion: item.latestVersion, mandatory: item.mandatory, title: item.title, message: item.message, actionLabel: item.actionLabel, dismissLabel: item.dismissLabel, updateUrl: item.updateUrl });
  return { minimumVersion: pick("minimumVersion"), latestVersion: pick("latestVersion"), byPlatform: Object.fromEntries(rows.map((item) => [item.platform, one(item)])) };
}

/* ---------- RiderAppConfig ---------- */

/**
 * Contract v0.4 (owner Q7 FINAL): the zone's methods are a subset of cash, card, apple_pay, in that order (v0.18.10: no google_pay).
 * A method is offered when it is ticked for the country (Settings › Payment methods) and Finance has it on for at least
 * one of the zone's categories on one platform. The wallet is separate (features.wallet, one balance per currency).
 */
function paymentMethods(base: Common, state: AppConfigState, zoneId: string): ZonePaymentMethod[] {
  const contexts = base.categoryIds.flatMap((category) => (["ios", "android"] as const).map((platform) => ({ zoneId, category, platform })));
  const on = PAYMENT_METHODS.filter((method) => contexts.some((context) => paymentPolicy(state.finance, context)[method])).map(zonePaymentMethodOf);
  return ZONE_PAYMENT_METHODS.filter((method) => base.settings.paymentMethods[method] && on.includes(method));
}

export function riderAppConfig(zoneId: string, state: AppConfigState) {
  const base = common(zoneId, state);
  return {
    ...header(zoneId, state, base),
    catalog: catalog(base),
    features: {
      scheduledRides: scheduledRides(base),
      wallet: switchOn(base, "rider", "wallet") && featureOn(base, "wallet", zoneId, "rider", state.now),
      // G2 (trip-pin-check 2026-11-27): the same as the zone's Dispatch "Rider PIN before Start" switch, like shareTrip.
      // The old Settings switch (switchOn(base, "rider", "pin")) stays in the book but no longer decides it.
      pin: base.zone.pickupPin.required,
      // v0.18.116: the older field says the same as the per-zone switch (the server serves it that way too).
      shareTrip: shareTrip(base.zone).on,
    },
    shareTrip: shareTrip(base.zone),
    liveLocation: liveLocationOf(base.zone),
    // v0.18.192 (contract.json#searchingSheet.setting): the searching sheet cards of the zone.
    searchingSheet: searchingSheetOf(base.zone.searchingSheet),
    // v0.18.200 (contract.json#busyCategory.setting): the busy pill on Choose your ride.
    busyLabel: busyLabelOf(base.zone.busyLabel),
    // Decision 180 (contract 0.18.257): the way to walk to the pickup and the top-rated drivers row of the zone.
    walkToPickup: walkToPickupOf(base.zone.walkToPickup),
    topRatedRow: topRatedRowOf(base.zone.topRatedRow),
    // v0.18.223 (contract.json#cardPayments.zoneSwitch): card + Apple Pay switch and hold extra % (cash-only country: off).
    cardPayments: cardPaymentsOf(base.zone.cardPayments, base.info.id),
    // v0.18.228 (contract.json#debtWallet.settings): the daily card debt tries of the zone (rider document only); never set
    // = not sent (the server reads missing as configDefaults.cardDebtRetry), so the published documents of older zones stay the same.
    ...(base.zone.cardDebtRetry ? { cardDebtRetry: cardDebtRetryOf(base.zone.cardDebtRetry) } : {}),
    // v0.18.155 (contract.json#driverProfile.setting): the zone's Dispatch › Safety switches.
    driverProfile: { on: base.zone.driverProfile?.on ?? CONFIG_DEFAULTS.driverProfileOn, reviews: base.zone.driverProfile?.reviews ?? CONFIG_DEFAULTS.driverReviewsOn },
    crashReports: crashReportsOf(base.zone, "rider"),
    paymentMethods: paymentMethods(base, state, zoneId),
    // v0.18.33 (fix job 5, owner Q6): Settings › Payment methods "Use wallet first" (default on); the rider's per-ride switch starts on.
    wallet: { usedFirst: base.settings.walletFirst !== false },
    tips: amountOptions(base.settings.tips, base.currency),
    // v0.18.10 (G8): Pricing › Tips & limits; cash tips only in the car unless cashAfterTrip. v0.18.91 job C8: the time in
    // the car is the admin's (per zone or the country standard, default 5), no longer a fixed 5.
    tipRules: { cashAfterTrip: base.settings.tipRules.cashAfterTrip, cashInCarMinutes: base.settings.tipRules.cashInCarMinutes, customAmount: base.settings.tipRules.customAmount, customMax: wire(base.settings.tipRules.customMax, base.currency) },
    raiseSteps: amountOptions(base.settings.raiseSteps, base.currency),
    /** Owner Q10: set per country in Pricing › Tips & limits, in local money; null = no cap. */
    promoCap: base.settings.promoCap === null ? null : wire(base.settings.promoCap, base.currency),
    pickupFee: riderPickupFee(base),
    // v0.18.17: the booking window and free-change time per zone (the server serves the same from the driver document).
    booking: { ...booking(base), pickupSpots: pickupSpots(base.zone), bookingHorizonDays: state.reservations.currentPolicy.bookingHorizonDays, minAheadMin: base.zone.reservation.booking.minAheadMin, maxAheadDays: base.zone.reservation.booking.maxAheadDays, freeChangeBeforeMin: base.zone.reservation.booking.freeChangeBeforeMin },
    cancelFees: cancelFees(base),
    // SV: no closerPct any more (the came-closer check is gone, contract pickupWaiting.headingCheck.replaces).
    cancelCheck: { on: base.zone.riderCancel.on },
    // v0.18.7 (G5 Q2): the same switch as the driver document (contract RiderAppConfig.waiting); the server copies the
    // driver zone's value when serving, so the rider's Terms can show the rule. Set in Dispatch › Waiting at pickup.
    waiting: { ...waiting(base), cancelAfterArrivedIsNoShow: base.zone.pickupWait.cancelAfterArrivedIsNoShow, ...waitingRules(base, state) },
    cancelReasons: base.country.cancelReasons.groups.rider.map((item) => ({ code: item.code, title: reasonText(item.title, state.riderLang) })),
    rideCheck: rideCheck(base, state),
    // v0.18.9 (G7): the server serves the driver document's routeChange to riders; the same value here.
    routeChange: routeChange(base),
    appUpdate: appUpdate(base, "rider"),
    /**
     * v0.18.6 (owner G4-E4): the zone's Dispatch rider raise limit (contract.json#configDocs.mustMatch). The server
     * writes the same value when Dispatch is published and when it serves GET /rider/config.
     */
    raisePrice: { maxFactor: base.zone.raisePrice.maxFactor },
    sourceRevisions: sourceRevisions(state),
  };
}

/* ---------- DriverAppConfig ---------- */

/**
 * One category's pickup pay for the driver app: tiered ranges (each km at its range's rate, minutes split by km share),
 * an optional maximum per ride, and the rider's fixed pickup fee (null when off). The driver app shows only the total.
 */
/** Radar zones drawn inside the zone, each with the rule it follows (a rule naming it wins over the rule for all). */
function radarZonesFor(zoneId: string, state: AppConfigState) {
  return radarZonesOf(state.dispatch, zoneId).map((zone) => {
    const rule = radarRuleFor(state.dispatch, zone.id, zone.country);
    return { id: zone.id, name: zone.name, ring: zone.ring.map(([lat, lng]) => ({ lat, lng })), rule: rule ? { id: rule.id, name: rule.name, seconds: rule.seconds, maxDrivers: rule.maxDrivers, repeat: rule.repeat } : null };
  });
}

/** RiderAppConfig.pickupFee (contract v0.5.0 §3.2): the rider's fixed pickup fee per category, live rides and reservations; null = off. */
function riderPickupFee(base: Common) {
  const fee = (own: { on: boolean; amount: number } | undefined) => (own?.on ? wire(own.amount, base.currency) : null);
  return {
    byCategory: Object.fromEntries(base.categoryIds.map((id) => {
      const rate = base.pricing.pickupPay.rates[id];
      return [id, { live: fee(rate?.riderFee.live), reservation: fee(rate?.riderFee.reservation) }];
    })),
  };
}

function pickupRate(rate: PickupRate | undefined, currency: CurrencyCode) {
  const fee = (own: { on: boolean; amount: number } | undefined) => (own?.on ? wire(own.amount, currency) : null);
  return {
    enabled: rate?.enabled ?? false,
    maxPerRide: rate && rate.maxPerRide !== null ? wire(rate.maxPerRide, currency) : null,
    ranges: (rate?.ranges ?? []).map((range) => ({ fromKm: range.fromKm, toKm: range.toKm, perKm: wire(range.krPerKm, currency), perMin: wire(range.krPerMinute, currency) })),
    riderFee: { live: fee(rate?.riderFee.live), reservation: fee(rate?.riderFee.reservation) },
  };
}

/**
 * The contract sample's top-level keys (one rate, free km, display), filled from the headline category so an app on
 * the older shape still reads something sensible: the first paid range's rate, a leading 0-rate range as free km.
 */
function pickupPay(base: Common) {
  const pay = base.pricing.pickupPay;
  const head = headlineCategory(base);
  const headRate = head ? pay.rates[head] : undefined;
  const ranges = headRate?.ranges ?? [];
  const paid = ranges.find((range) => range.krPerKm > 0 || range.krPerMinute > 0);
  const leadingFree = ranges[0] && ranges[0].krPerKm === 0 && ranges[0].krPerMinute === 0 && ranges[0].toKm !== null ? ranges[0].toKm : 0;
  const top = pickupRate(headRate, base.currency);
  return {
    perKm: wire(paid?.krPerKm ?? 0, base.currency),
    perMin: wire(paid?.krPerMinute ?? 0, base.currency),
    freeKm: leadingFree,
    freeMin: 0,
    ranges: top.ranges,
    maxPerRide: top.maxPerRide,
    display: "total" as const,
    offers: { ...pay.offers },
    byCategory: Object.fromEntries(base.categoryIds.map((id) => [id, pickupRate(pay.rates[id], base.currency)])),
  };
}

const codes = (list: readonly CancelReason[]) => list.map((item) => item.code);

/** Driver texts (Content › Driver texts) plus the cancel reason titles as "cancelReason.<code>" and ".subtitle", English where a language is empty. */
function driverTexts(base: Common, state: AppConfigState) {
  const own = driverAppTexts(state.driverTexts).byLanguage;
  const book = base.country.cancelReasons;
  const reasons = [book.noShow, ...(["driverBeforeTrip", "driverDuringTrip", "driverNextTrip", "scheduled"] as const).flatMap((group) => book.groups[group])];
  return {
    byLanguage: Object.fromEntries(LANGS.map(({ id: lang }) => [lang, {
      // BQ-A09: driver texts have sv / fr / en only; the cancel reasons below still fill every language.
      ...(own as Partial<Record<LangId, Record<string, string>>>)[lang],
      ...Object.fromEntries(reasons.flatMap((item) => {
        const subtitle = reasonText(item.subtitle, lang);
        return [[`cancelReason.${item.code}`, reasonText(item.title, lang)], ...(subtitle ? [[`cancelReason.${item.code}.subtitle`, subtitle]] : [])];
      })),
    }])),
  };
}

/** Admin ride type ids → contract DriverAppConfig.reservations.rideTypes keys. */
export const RESERVATION_RIDE_TYPE_KEYS = { normal: "normal", airport: "airport", long: "longTrip", premium: "comfortPremium", event: "event" } as const satisfies Record<RideTypeId, string>;

/**
 * Contract v0.4.1 DriverAppConfig.reservations: the zone's Dispatch › Reservations timings for the driver app
 * (CONTRACT.md §6.1). v0.4.2: no leaveNow, Leave now always opens the trip. lateBackupAfterMin is the offline rule (offlineBackupAfterMin); lateEta is the running-late ETA watch.
 */
function driverReservations(zone: ZoneDispatch, market?: MarketId) {
  const resv = zone.reservation;
  return {
    on: resv.on,
    lateWarn: resv.lateWarn,
    offlineBackupAfterMin: resv.lateBackupAfterMin,
    homePopupAfterMin: resv.homePopupAfterMin,
    exclusiveBeforeMin: resv.exclusiveBeforeMin,
    radarBeforeMin: resv.radarBeforeMin,
    onDriverCancel: resv.onDriverCancel,
    hideClashing: resv.hideClashing,
    towardPickup: resv.towardPickup,
    towardPickupBeforeMin: resv.towardPickupBeforeMin,
    longTripKm: zone.longTripKm,
    driverLateCancelHours: resv.driverLateCancelHours,
    lateCancelLimit: resv.latePauseAfter,
    lateCancelPeriodDays: resv.latePeriodDays,
    pauseDays: resv.latePauseDays,
    assignAcceptSeconds: resv.assignAcceptSec,
    rideTypes: Object.fromEntries((Object.keys(RESERVATION_RIDE_TYPE_KEYS) as RideTypeId[]).map((id) => {
      const rule = resv.types[id];
      return [RESERVATION_RIDE_TYPE_KEYS[id], { onlineBeforeMin: rule.onlineBeforeMin, spareMin: rule.spareMin, reminderMin: rule.remindLastMin > 0 ? [rule.remindFirstMin, rule.remindLastMin] : [rule.remindFirstMin] }];
    })) as Record<(typeof RESERVATION_RIDE_TYPE_KEYS)[RideTypeId], { onlineBeforeMin: number; spareMin: number; reminderMin: number[] }>,
    lateEta: { on: resv.lateEta.on, toleranceMin: resv.lateEta.toleranceMin, checkEverySeconds: resv.lateEta.checkEverySeconds, reassignTo: resv.lateEta.reassignTo },
    // v0.18.17 Book later (contract.json#bookLater): the booking policy and who sees a booked ride, read by the server.
    ...reservationBookingParts(resv, market),
  };
}

/** v0.18.17 (contract.json#configDefaults.reservations): the Book later keys of DriverAppConfig.reservations. */
export function reservationBookingParts(resv: ZoneDispatch["reservation"], country?: MarketId) {
  const b = resv.booking;
  return {
    minAheadMin: b.minAheadMin,
    maxAheadDays: b.maxAheadDays,
    soonBeforeMin: b.soonBeforeMin,
    listTo: resv.listTo,
    listMinRating: resv.listMinRating,
    listGroupSize: resv.listGroupSize,
    listNearKm: resv.listNearKm,
    listAreaTrips: resv.listAreaTrips,
    listGroupId: resv.listGroupId ? resv.listGroupId : null,
    listOpenAll: resv.listOpenAll,
    listOpenAllAfterMin: resv.listOpenAllAfterMin,
    noticeOn: b.noticeOn,
    noticeMaxDrivers: b.noticeMaxDrivers,
    homePopup: resv.homePopup,
    noDriverAlertMin: b.noDriverAlertMin,
    riderReminderMin: b.riderReminderMin,
    freeChangeBeforeMin: b.freeChangeBeforeMin,
    maxTripKm: b.maxTripKm,
    // Owner BL-Q2: "Start looking for a driver" (default 30) is the server's search start.
    dispatchBeforeMin: resv.searchBeforeMin,
    listHomeKm: resv.listHomeKm,
    listAtTimeKm: b.listAtTimeKm,
    listAtTimeMin: b.listAtTimeMin,
    changeAnswerMin: b.changeAnswerMin,
    arriveEarlyMin: b.arriveEarlyMin,
    // v0.18.35 FIX JOB 4 (contract.json#bookedTakeBack): Book later › Late driver.
    takeBackLateMin: b.takeBackLateMin,
    takeBackKeepIfDriveMin: b.takeBackKeepIfDriveMin,
    takeBackUntilMinBeforePickup: b.takeBackUntilMinBeforePickup,
    // v0.18.39 §63 (P17): a booked ride with no driver ends at pickup + this many minutes.
    noDriverStopAfterMin: b.noDriverStopAfterMin,
    // v0.18.81 B1.34 (contract.json#bookLater.riderCap): the server refuses the next booked ride over it (409 booked_rides_limit).
    maxOpenPerRider: b.maxOpenPerRider,
    // v0.18.172 (contract.json#preferredAreas.maxPerDriver): PUT /driver/preferred-areas over it is 400 too_many_areas.
    preferredAreasMax: b.preferredAreasMax,
    // v0.18.202 (Fable 2026-12-05): drivers with no favourite areas get the booked-ride notice (default true).
    noticeWithoutPreferredAreas: b.noticeWithoutPreferredAreas,
    // Owner C (v0.18.19): the booked-ride raise is saved on the server; the live-ride bonus limit applies too.
    raiseFare: resv.raiseFare,
    // The country's highest (500 kr in Sweden) = no cap of its own: null, the live-ride limit only (contract default).
    raiseMax: country && resv.raiseMax === raiseCap(country) ? null : resv.raiseMax,
  };
}

export function driverAppConfig(zoneId: string, state: AppConfigState) {
  const base = common(zoneId, state);
  const { zone, country } = base;
  const wait = waiting(base);
  // Q43: the waiting fee is all the driver's; Q44: the no-show fee share is a country rule in Dispatch.
  const share = { driverSharePct: country.noShowDriverSharePct, driverShareWaitPct: CONFIG_DEFAULTS.waitingDriverSharePct };
  return {
    ...header(zoneId, state, base),
    catalog: catalog(base),
    features: {
      scheduledRides: scheduledRides(base),
      performance: ["showRating", "showAcceptance", "showCancellation"].some((id) => switchOn(base, "driver", id)),
      showRating: switchOn(base, "driver", "showRating"),
      showAcceptance: switchOn(base, "driver", "showAcceptance"),
      showCancellation: switchOn(base, "driver", "showCancellation"),
    },
    paymentMethods: paymentMethods(base, state, zoneId),
    booking: booking(base),
    offers: {
      radarSeconds: zone.radar.seconds,
      exclusiveSeconds: zone.exclusive.seconds,
      radarOn: zone.radar.on,
      exclusiveOn: zone.exclusive.on,
      assignAcceptSeconds: zone.reservation.assignAcceptSec,
      offerCard: { ...zone.offerCard },
      // v0.18.6 (owner G4-E7): no exclusiveReasons any more (deprecated and ignored, contract.json#driverOffers.whyYouRemoved).
      autoOffline: { on: zone.autoOffline.on, missedExclusive: zone.autoOffline.after, noFixMinutes: zone.autoOffline.noFixMinutes, reopenGraceSeconds: zone.autoOffline.reopenGraceSeconds ?? CONFIG_DEFAULTS.reopenGraceSeconds, ...silentPart(zone.autoOffline), hiddenComesBackMin: zone.hiddenComesBackMin },
      radarApp: { ...zone.radarApp },
      exclusiveWhileDriving: { ...zone.exclusiveWhileDriving },
      // Radar zones drawn inside this zone and the rules that apply to them (Radar · Exclusive · Reservations). Additive keys.
      radarZones: radarZonesFor(zoneId, state),
    },
    pickupPay: pickupPay(base),
    driverBonus: driverBonus(base),
    cancelFees: driverCancelFees(base),
    waiting: {
      freeWaitMin: wait.freeWaitMin, perMin: wait.perMin, noShowAfterMin: wait.noShowAfterMin, noShowFee: wait.noShowFee, ...share,
      // v0.18.7 (G5 Q2): the server copies it into the rider document when serving GET /rider/config.
      cancelAfterArrivedIsNoShow: zone.pickupWait.cancelAfterArrivedIsNoShow,
      // v0.18.93 (job C9, contract.json#autoArrive): Dispatch › Waiting at pickup, per zone; the server reads them.
      autoArriveMeters: zone.pickupWait.autoArriveMeters,
      leaveMeters: zone.pickupWait.leaveMeters,
      byCategory: wait.byCategory,
      ...waitingRules(base, state),
    },
    // v0.18.8 (G6, contract.json#arrivedWaiting.pin): Dispatch › Safety "Rider PIN before Start", per zone, default off.
    pickupPin: { required: zone.pickupPin.required, maxAttempts: zone.pickupPin.maxAttempts, lockMinutes: zone.pickupPin.lockMinutes },
    destinationMode: { perDay: zone.destinationMode.perDay, ...destinationModeForDriverApp(zone.destinationMode) },
    nextTrips: { on: true, ...nextTripsForDriverApp(zone.nextTrips) },
    reservations: driverReservations(zone, base.info.id),
    cancelReasons: {
      driverBeforeTrip: codes(country.cancelReasons.groups.driverBeforeTrip),
      driverDuringTrip: codes(country.cancelReasons.groups.driverDuringTrip),
      driverNextTrip: codes(country.cancelReasons.groups.driverNextTrip),
      scheduled: codes(country.cancelReasons.groups.scheduled),
      noShow: [country.cancelReasons.noShow.code],
    },
    // v0.18.13 (contract.json#drivingLimits). BQ-V21 (decisions/driving-time-limits.md:2-4, owner "12 hours driving … not
    // online time" + "6 hours offline so reset all time"): per country, Dispatch › Drivers › Rest after long work —
    // maxHoursPerDay (default 12, 0 = no limit), resetAfterOfflineHours (default 6), restMinutes = the break length the app
    // shows (contract default 30; before this rest hours × 60).
    drivingLimits: { maxHoursPerDay: country.rest.workHours, restMinutes: country.rest.restMinutes, resetAfterOfflineHours: country.rest.resetAfterOfflineHours, on: country.rest.on, warnFirstMin: country.rest.warnFirstMin, warnLastMin: country.rest.warnLastMin, blockOnline: country.rest.blockOnline },
    // v0.18.13 (contract.json#pickupWaiting.headingCheck, G5-8). BQ-V22 (decisions/driver-g5.md:9,16 "80 % default, admin
    // can change"): headingPct / notHeadingMinutes per zone from Dispatch › Rides › Rider cancels: smart check. SV: `on` is
    // that card's "Smart cancel check" switch (contract pickupWaiting.headingCheck.setting maps it to on).
    // v0.18.35 (owner Q-A, FIX JOB 4): reassign is always false (a live ride is never taken back; read-only in the panel);
    // the "not driving to the rider" notice is Dispatch › Book later › Late driver.
    headingCheck: { on: zone.riderCancel.on, headingPct: zone.riderCancel.headingPct, notHeadingMinutes: zone.riderCancel.notHeadingMinutes, reassign: false, notice: zone.reservation.booking.notHeadingNotice, noticeEveryMin: zone.reservation.booking.notHeadingNoticeEveryMin },
    // Job 21, v0.18.236 (contract.json#longRide): not set = not sent (the server reads missing as off). As typed: the publish check names a wrong number.
    ...(base.zone.longRide ? { longRide: base.zone.longRide } : {}),
    rideCheck: rideCheck(base, state),
    routeChange: routeChange(base),
    // v0.18.122 L20 stream (contract.json#driverOneStream.setting): Dispatch › Drivers "One live connection per driver phone", default off.
    // v0.18.150 L20 stream backup (contract.json#driverOneStreamFallback.setting): the two numbers under that switch.
    realtime: { oneStream: zone.oneStream?.on ?? CONFIG_DEFAULTS.driverOneStream, oneStreamFallback: { ...(zone.oneStreamFallback ?? CONFIG_DEFAULTS.driverOneStreamFallback) } },
    texts: driverTexts(base, state),
    notices: driverAppNotices(state.driverNotices, base.info.id),
    appUpdate: appUpdate(base, "driver"),
    crashReports: crashReportsOf(base.zone, "driver"),
    // v0.18.223 (contract.json#cardPayments.driverApp): the same value as the rider document.
    cardPayments: cardPaymentsOf(base.zone.cardPayments, base.info.id),
    sourceRevisions: sourceRevisions(state),
  };
}

export type RiderAppConfig = ReturnType<typeof riderAppConfig>;
export type DriverAppConfig = ReturnType<typeof driverAppConfig>;

/** "movera-rider-app-config-Z001-v12.json" */
export function appConfigFileName(app: AppId, doc: { zoneId: string; version: number }): string {
  return `movera-${app}-app-config-${doc.zoneId}-v${doc.version}.json`;
}
