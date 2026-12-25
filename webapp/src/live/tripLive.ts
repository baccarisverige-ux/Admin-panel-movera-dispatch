/**
 * Driver group 5 (contract v0.18.7, Rules decisions/driver-g5.md), the live trip facts the admin shows: the server's
 * road-route ETA and distance (status item 2 / Q4, contract.json#pickupWaiting.eta), the driver's position for the map
 * (adminLiveRow), the cancel fee in words (Q2 / Q6: which rule, paid or owed, the driver's share) and the rider's debt
 * per currency (Q3). Pure functions, so node --test covers them against the contract's fixture cases.
 */
import contract from "../../../contracts/contract.json" with { type: "json" };
import type { LatLng } from "../dashboard/route.ts";
import type { LiveTripFacts } from "../api/seed.ts";
import type { CancelReasonBook, LangId } from "../dispatch/offers.ts";
import { reasonText } from "../dispatch/offers.ts";
import { hasMessage, tr, translate } from "../i18n/core.ts";
import type { AppLanguage } from "../i18n/languages.ts";
import { formatMoney, isCurrency } from "../domain/money.ts";
import { CONFIG_DEFAULTS } from "../config/zoneDefaults.ts";

export type LiveEta = NonNullable<LiveTripFacts["eta"]>;
export type LiveCancellation = NonNullable<LiveTripFacts["cancellation"]>;

/** The server refreshes the ETA this often (contract.json#pickupWaiting.eta.everySeconds); the lists follow at the same pace. */
export const ETA_EVERY_SECONDS: number = contract.pickupWaiting.eta.everySeconds;
/** An ETA older than this is replaced by the server's estimate on reads; the admin greys it. */
export const ETA_STALE_AFTER_SECONDS: number = contract.pickupWaiting.eta.staleAfterSeconds;

/** Whole minutes rounded up, at least 1 (both apps show the same). */
export function etaMinutes(etaSeconds: number): number {
  return Math.max(1, Math.ceil(etaSeconds / 60));
}

/**
 * Owner 2026-10-29: kilometres with one decimal from 1 km (3.4 km), 100 m steps under 1 km (900, 800 m …), 10 m steps
 * under 100 m (90, 80 m …). Rounded DOWN so the number only shrinks as the car comes nearer; never under 10 m
 * (contract.json#pickupWaiting.eta.distanceDisplay, cases in fixtures/pickup_waiting.json#distanceDisplay).
 */
export function distanceDisplay(meters: number): { unit: "km" | "m"; value: number } {
  const whole = Math.max(0, Math.floor(meters));
  if (whole >= 1000) return { unit: "km", value: Math.floor(whole / 100) / 10 };
  if (whole >= 100) return { unit: "m", value: Math.floor(whole / 100) * 100 };
  return { unit: "m", value: Math.max(10, Math.floor(whole / 10) * 10) };
}

/** "3,4 km" (sv), "3.4 km" (en), "800 m": the number in the panel's language. */
export function formatDistance(meters: number, locale: string): string {
  const shown = distanceDisplay(meters);
  const number = new Intl.NumberFormat(locale, shown.unit === "km" ? { minimumFractionDigits: 1, maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }).format(shown.value);
  return `${number} ${shown.unit}`;
}

/** "4 min · 1,2 km": the live row's ETA and distance to the pickup or the drop-off. */
export function etaLine(eta: LiveEta, locale: string): string {
  return `${etaMinutes(eta.etaSeconds)} min · ${formatDistance(eta.distanceMeters, locale)}`;
}

/**
 * True when the ETA is the last known one: the server says source "stale" (no driver position for more than 120 s,
 * the previous number kept, checker round 1), or the admin's own copy is older than the contract's stale limit.
 */
export function etaIsStale(eta: LiveEta, nowMs: number): boolean {
  if (eta.source === "stale") return true;
  const at = Date.parse(eta.at);
  return Number.isFinite(at) && nowMs - at > ETA_STALE_AFTER_SECONDS * 1000;
}

/** The driver's way on the map: from the car to the pickup (to the drop-off once the rider is on board). */
export function approachOf(facts: Pick<LiveTripFacts, "driverLocation" | "eta" | "pickup" | "dropoff"> & Pick<Partial<LiveTripFacts>, "legLine">): LatLng[] {
  // route-eta-2026-12-01 (owner 2026-12-01: "the route must ALWAYS be a real road route, never a straight line"): the
  // server's road line of the leg under way (legRoute, the one the ETA follows, re-routes included), never the
  // straight car → target line it drew before. No road line yet: nothing is drawn.
  if (!facts.driverLocation) return [];
  const target = facts.eta?.target === "dropoff" ? "dropoff" : "pickup";
  const leg = facts.legLine;
  return leg && leg.target === target && isRoadLine(leg.points) ? leg.points : [];
}

/** route-eta-2026-12-01: a road line has more than two points; two points is the straight estimate, never drawn. */
export function isRoadLine(points: readonly unknown[]): boolean {
  return points.length > 2;
}

/** Google's encoded polyline (precision 5) as [lat, lng] points. */
export function decodePolyline(encoded: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

/** The car as a point on the trip map, or none when the server sent no position. */
export function driverPointOf(facts: Pick<LiveTripFacts, "driverLocation">, label: string): { id: string; label: string; at: LatLng; tone: "driver" }[] {
  return facts.driverLocation ? [{ id: "driver", label, at: [facts.driverLocation.lat, facts.driverLocation.lng], tone: "driver" }] : [];
}

/** Money in the trip's currency ("65,00 kr", "6,50 €"); an unknown currency as "6.50 XYZ". */
export function tripMoney(amountMinor: number, currency: string): string {
  if (isCurrency(currency)) return formatMoney({ amountMinor, currency });
  return `${(amountMinor / 100).toFixed(2)} ${currency}`;
}

/** Which rule set the fee (Q2): the no-show fee or the cancel fee; null while no fee is on the trip. */
export function feeKindOf(cancellation: Pick<LiveCancellation, "feeMinor" | "feeKind"> | null): "cancel" | "no_show" | null {
  if (!cancellation || cancellation.feeMinor === null) return null;
  return cancellation.feeKind === "no_show" ? "no_show" : "cancel";
}

/** paid / owed / waived as the server says (a refunded fee stays waived, v0.18.8); an older server without feeStatus answers null. */
export function feeStatusOf(cancellation: Pick<LiveCancellation, "feeMinor" | "feeStatus"> | null): "paid" | "owed" | "waived" | null {
  if (!cancellation || cancellation.feeMinor === null) return null;
  return cancellation.feeStatus === "paid" || cancellation.feeStatus === "owed" || cancellation.feeStatus === "waived" ? cancellation.feeStatus : null;
}

/** The fee can be waived while it is on the trip and not waived yet (POST /admin/trips/{tripId}/adjust waiveCancelFee). */
export function canWaiveFee(cancellation: Pick<LiveCancellation, "feeMinor" | "feeStatus"> | null): boolean {
  return Boolean(cancellation && cancellation.feeMinor !== null && cancellation.feeMinor > 0 && cancellation.feeStatus !== "waived");
}

/**
 * The cancel reason in words: the admin's own title for the code (Dispatch › Cancel reasons, every group and the
 * no-show reason), else the code with its underscores as spaces, so the page never shows "rider_not_at_pickup".
 */
export function reasonWords(code: string | undefined | null, book: CancelReasonBook | null, lang: LangId): string {
  if (!code) return "";
  if (book) {
    const all = [...Object.values(book.groups).flat(), book.noShow];
    const hit = all.find((item) => item.code === code);
    const own = hit ? (hit.title[lang] ?? "").trim() : "";
    if (own) return own;
    // G5 live re-test round 2: a title with no text in this language reads through the panel's own words for its
    // English (FR "Autre chose" for "Something else"), the same language tr() uses; English only without them.
    const text = hit ? reasonText(hit.title, lang) : "";
    if (text) return translate(lang as AppLanguage, text);
  }
  const plain = code.replace(/^(admin_|system_|next_trip_|scheduled_)/, "").replaceAll("_", " ").trim();
  // G5 live test: a rider's reason the book does not list ("something_else") reads in the admin's language
  // when the panel has words for it (FR "Autre chose"), else as English words.
  return plain ? translate(lang as AppLanguage, plain.charAt(0).toUpperCase() + plain.slice(1)) : code;
}

/**
 * G5 live re-test: the trip page's "Reason: …" line. A reason the admin's book or the panel's words know reads as words
 * only (FR "Autre chose"); an unknown code keeps the code in parentheses so it can still be looked up. English has no
 * dictionary (the keys are English), so there the words alone are shown.
 */
export function reasonLine(code: string | undefined | null, book: CancelReasonBook | null, lang: LangId): string {
  if (!code) return "";
  const words = reasonWords(code, book, lang);
  const inBook = Boolean(book && [...Object.values(book.groups).flat(), book.noShow].some((item) => item.code === code));
  const plain = code.replace(/^(admin_|system_|next_trip_|scheduled_)/, "").replaceAll("_", " ").trim();
  const known = inBook || (() => { const key = plain.charAt(0).toUpperCase() + plain.slice(1); return lang === "en" || translate(lang as AppLanguage, key) !== key || hasMessage(key); })();
  return known ? words : `${words} (${code})`;
}

/** The amounts a rider owes, one per currency (Q3): the server's list, else the one outstanding amount, else none. */
export function owedByCurrency(facts: { outstandingByCurrency?: { amountMinor: number; currency: string }[]; outstandingMinor: number | null; currency: string | null } | null | undefined): { amountMinor: number; currency: string }[] {
  if (!facts) return [];
  const list = (facts.outstandingByCurrency ?? []).filter((money) => money.amountMinor > 0);
  if (list.length) return list;
  return facts.outstandingMinor && facts.outstandingMinor > 0 && facts.currency ? [{ amountMinor: facts.outstandingMinor, currency: facts.currency }] : [];
}

/** v0.18.28 (fix job 6, owner Q4): the rider's wallet balances, one per currency; an older server's one wallet amount. */
export function walletByCurrency(facts: { walletByCurrency?: { amountMinor: number; currency: string }[]; walletMinor: number | null; currency: string | null } | null | undefined): { amountMinor: number; currency: string }[] {
  if (!facts) return [];
  if (facts.walletByCurrency) return facts.walletByCurrency.filter((money) => money.amountMinor !== 0);
  return facts.walletMinor && facts.currency ? [{ amountMinor: facts.walletMinor, currency: facts.currency }] : [];
}

/**
 * "65,00 € · 30,00 kr": each wallet balance in its own currency, never a sum; "0" in [fallback] when there is none.
 * S5 J9 (v0.18.84 debtModel.riderWallet): a balance below 0 is what the rider owes ("Owes 50,00 kr").
 */
export function walletText(balances: readonly { amountMinor: number; currency: string }[], fallback: string): string {
  if (!balances.length) return tripMoney(0, fallback);
  return balances.map((money) => (money.amountMinor < 0 ? tr("Owes {0}", [tripMoney(-money.amountMinor, money.currency)]) : tripMoney(money.amountMinor, money.currency))).join(" · ");
}

/**
 * S5 J9 (v0.18.84): the two new WalletEntry kinds in words; fee = an unpaid cancel / no-show fee, debt_paid = that debt
 * paid with a trip (contract texts.walletFee / walletDebtPaid). Any other kind shows as it is. No admin route lists
 * wallet entries yet (the contract has none), so this is ready for the rider's wallet history.
 */
const WALLET_KIND_LABEL: Record<string, string> = { fee: "Unpaid fee", debt_paid: "Unpaid fee paid" };
export function walletKindLabel(kind: string): string {
  const label = WALLET_KIND_LABEL[kind];
  return label ? tr(label as Parameters<typeof tr>[0]) : kind;
}

/** "100,00 kr · 10,00 €": every owed amount in its own currency. */
export function owedText(owed: readonly { amountMinor: number; currency: string }[]): string {
  return owed.map((money) => tripMoney(money.amountMinor, money.currency)).join(" · ");
}

/**
 * A trip going on with a driver (the live rows that carry a position and an ETA). With the trip `kind`, a booked ride
 * the driver only holds for later (isHeldBookedRide) is not one yet (S7 M1/T1).
 */
export function isLiveWithDriver(status: string, driverId: string | null | undefined, kind?: string): boolean {
  return Boolean(driverId) && ["accepted", "driver_to_pickup", "arrived", "rider_onboard", "in_trip", "approaching_dropoff"].includes(status) && !isHeldBookedRide(status, kind);
}

/**
 * v0.18.50 §72 (L6) and supervisor S7 (M1, T1): a booked ride a driver holds for later (kind scheduled, accepted, not
 * started). It is not on the road yet: no ETA and no live trip on the map; Reassign puts it back in Scheduled rides.
 */
export function isHeldBookedRide(status: string, kind: string | undefined): boolean {
  return kind === "scheduled" && status === "accepted";
}

/**
 * Owner 2026-10-31 (live trip page said "Up to 0,00 kr … hard max 0,00 kr"): the driver bonus limits of a trip's
 * country from the document the server enforces them with (the zone's live driver_app_config → document.driverBonus
 * { defaultLimit, hardMax }, CONTRACT.md §6.5), else the contract's configDefaults for the country. Never 0 unless the
 * server says 0; the limit never passes the hard max.
 */
export function liveBonusLimits(doc: unknown, country: string): { limitMinor: number; hardMaxMinor: number } {
  const defaults = (CONFIG_DEFAULTS.countries as Record<string, { driverBonus: { defaultLimit: { amountMinor: number }; hardMax: { amountMinor: number } } }>)[country]?.driverBonus;
  const bonus = (doc as { driverBonus?: { defaultLimit?: { amountMinor?: unknown }; hardMax?: { amountMinor?: unknown } } } | null | undefined)?.driverBonus;
  const minor = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback);
  const hardMaxMinor = minor(bonus?.hardMax?.amountMinor, defaults?.hardMax.amountMinor ?? 0);
  const limitMinor = Math.min(hardMaxMinor, minor(bonus?.defaultLimit?.amountMinor, defaults?.defaultLimit.amountMinor ?? 0));
  return { limitMinor, hardMaxMinor };
}

/** Pricing › Tips & limits of a country with the "Driver bonus limit" field scrolled to and focused. */
export function driverBonusSettingLink(country: string, zoneId?: string): string {
  return `/pricing?tab=extras&section=driver-bonus&focus=driverBonusLimit&country=${encodeURIComponent(country)}${zoneId ? `&zone=${encodeURIComponent(zoneId)}&scope=${encodeURIComponent(zoneId)}` : ""}`;
}

/** The id of the "Driver bonus limit" input in Pricing › Tips & limits (the deep link focuses exactly this field). */
export const DRIVER_BONUS_LIMIT_INPUT_ID = "driver-bonus-limit-input";

type MoneyLike = { amountMinor: number } | null | undefined;
type BonusTrip = { driverBonus?: MoneyLike; commission?: MoneyLike; moveraKeepsNow?: MoneyLike; driverBonusByKind?: { exclusive?: MoneyLike; radar?: MoneyLike } | null };

/**
 * Owner bug 2026-11-01 ("Exclusif" arrived as Radar): the server keeps the admin's money per kind of offer
 * (TripProjection.driverBonusByKind); an older server sends one driverBonus for both kinds.
 */
export function bonusByKind(trip: BonusTrip): { exclusiveMinor: number; radarMinor: number } {
  const one = trip.driverBonus?.amountMinor ?? 0;
  return { exclusiveMinor: trip.driverBonusByKind?.exclusive?.amountMinor ?? one, radarMinor: trip.driverBonusByKind?.radar?.amountMinor ?? one };
}

/**
 * Movera's commission before any bonus: the server's commission already has the bonus taken off, and the Add money box
 * takes it off itself (owner photo 2026-11-01: "Movera paie 353,80 kr de plus" counted the 200 kr twice).
 * BQ-M24 (v0.18.92 moneyBase.commissionRow.admin, "Add money box"): it starts from what Movera keeps now (the admin
 * moveraKeepsNow, the lost-driver payment already off) when the server sends it; an older server: its commission.
 */
export function commissionBeforeBonus(trip: BonusTrip): number {
  // A29 round 2 (FU-A29-1): without the server's moveraKeepsNow → NaN ("Not connected yet"), never the stored commission or 0.
  const keeps = trip.moveraKeepsNow && Number.isFinite(trip.moveraKeepsNow.amountMinor) ? trip.moveraKeepsNow.amountMinor : NaN;
  return keeps + (trip.driverBonus?.amountMinor ?? 0);
}

/**
 * route-eta-2026-12-01 (single source): the newest ETA follows a leg version the page has not read (TripProjection.leg):
 * the trip is read again so the map shows the server's new road line (a re-route).
 */
export function legOutOfDate(facts: Pick<Partial<LiveTripFacts>, "etaLegVersion" | "legLine"> | null | undefined): boolean {
  const wanted = facts?.etaLegVersion ?? 0;
  return wanted > 0 && wanted !== (facts?.legLine?.version ?? 0);
}

/** Review round 3: the server ETA aged by the time since its tick (as the dashboard card and both apps show it). */
export function agedEtaSeconds(eta: { etaSeconds: number; at: string }, nowMs: number): number {
  const at = Date.parse(eta.at);
  const age = Number.isFinite(at) ? Math.max(0, (nowMs - at) / 1000) : 0;
  // Fable round 5: past the 120 s stale limit the count-down stops there (the screen marks it stale); it never
  // jumps back to the value as sent.
  return Math.max(0, Math.round(eta.etaSeconds - Math.min(age, 120)));
}

/** Whole minutes without a position from the driver, of the server's TripProjection.driverSilentAlert; null = no mark. */
export function silentForMinutes(alert: Record<string, unknown> | null | undefined, now: number): number | null {
  const since = typeof alert?.["silentSince"] === "string" ? Date.parse(alert["silentSince"]) : NaN;
  return Number.isFinite(since) ? Math.max(0, Math.floor((now - since) / 60_000)) : null;
}
