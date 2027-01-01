/**
 * Pricing › Pickup pay, driver side (MONEY): read from and written to the driver document
 * (DriverAppConfig.pickupPay, contracts/CONTRACT.md §3.2). The rider's fixed pickup fee is the pricing document's and
 * is not touched here. A document this page does not understand is "not read" (null), never the built-in amounts.
 */
import { fromMajor, type CurrencyCode } from "../domain/money.ts";
import { noPickupPay, PICKUP_OFFERS, type PickupPay, type PickupRange, type PickupRate, type RiderFee } from "../pricing/pickupPay.ts";
import { changedByBoth, patchChanged, type Doc } from "./configDocs.ts";

const isPlain = (value: unknown): value is Doc => typeof value === "object" && value !== null && !Array.isArray(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const KINDS = PICKUP_OFFERS.map((item) => item.kind);

/**
 * The driver side of a driver document's pickupPay. No pickupPay at all = nothing set yet (noPickupPay); a category the
 * document does not list has no pickup pay (the contract), so it is shown off. null = not understood.
 */
export function pickupPayOf(driver: Doc, categoryIds: readonly string[], currency: CurrencyCode, minorUnits: number): PickupPay | null {
  const stored = driver["pickupPay"];
  const pay = noPickupPay(categoryIds);
  if (stored === undefined || stored === null) return pay;
  if (!isPlain(stored) || !isPlain(stored["offers"]) || !isPlain(stored["byCategory"])) return null;
  for (const kind of KINDS) {
    const on = stored["offers"][kind];
    if (typeof on !== "boolean") return null;
    pay.offers[kind] = on;
  }
  const amount = (money: unknown): number | null => (isPlain(money) && money["currency"] === currency && Number.isInteger(money["amountMinor"]) && (money["amountMinor"] as number) >= 0 ? (money["amountMinor"] as number) / minorUnits : null);
  for (const [id, rate] of Object.entries(stored["byCategory"])) {
    const own = pay.rates[id];
    if (!own) continue; // A category this admin does not know stays the server's.
    if (!isPlain(rate) || typeof rate["enabled"] !== "boolean" || !Array.isArray(rate["ranges"]) || !rate["ranges"].length) return null;
    const max = rate["maxPerRide"] === null ? null : amount(rate["maxPerRide"]);
    if (max === null && rate["maxPerRide"] !== null) return null;
    const ranges: PickupRange[] = [];
    for (const range of rate["ranges"] as unknown[]) {
      if (!isPlain(range)) return null;
      const { fromKm, toKm } = range;
      const perKm = amount(range["perKm"]);
      const perMin = amount(range["perMin"]);
      if (typeof fromKm !== "number" || (toKm !== null && typeof toKm !== "number") || perKm === null || perMin === null) return null;
      ranges.push({ fromKm, toKm, krPerKm: perKm, krPerMinute: perMin });
    }
    pay.rates[id] = { ...own, enabled: rate["enabled"], maxPerRide: max, ranges };
  }
  return pay;
}

const driverSide = (rate: PickupRate | undefined) => (rate ? [rate.enabled, rate.maxPerRide, rate.ranges.map((range) => [range.fromKm, range.toKm, range.krPerKm, range.krPerMinute])] : null);
/** The same driver side (the rider's fees do not count). */
export function samePickupPay(a: PickupPay, b: PickupPay): boolean {
  return KINDS.every((kind) => a.offers[kind] === b.offers[kind]) && Object.keys({ ...a.rates, ...b.rates }).every((id) => same(driverSide(a.rates[id]), driverSide(b.rates[id])));
}

const wireRate = (rate: PickupRate, currency: CurrencyCode): Doc => ({
  enabled: rate.enabled,
  maxPerRide: rate.maxPerRide === null ? null : fromMajor(rate.maxPerRide, currency),
  ranges: rate.ranges.map((range) => ({ fromKm: range.fromKm, toKm: range.toKm, perKm: fromMajor(range.krPerKm, currency), perMin: fromMajor(range.krPerMinute, currency) })),
});

const partOf = (pay: PickupPay, ids: readonly string[], currency: CurrencyCode): Doc => ({ pickupPay: { offers: Object.fromEntries(KINDS.map((kind) => [kind, pay.offers[kind]])), byCategory: Object.fromEntries(ids.map((id) => [id, wireRate(pay.rates[id]!, currency)])) } });

/** Another admin published, since the page read it, a pickup pay value this admin changed too. Unreadable = the same. */
export function pickupMoved(live: Doc, read: PickupPay, now: PickupPay, { currency, factor }: { currency: CurrencyCode; factor: number }): boolean {
  const ids = Object.keys(now.rates).filter((id) => read.rates[id]);
  const pay = pickupPayOf(live, ids, currency, factor);
  return !pay || changedByBoth(partOf(read, ids, currency), partOf(pay, ids, currency), partOf(read, ids, currency), partOf(now, ids, currency));
}

/**
 * `doc` with only what the admin changed between `read` and `now`. A category the document did not list is written
 * whole (the contract asks for every key), an untouched one is left out. The document's other keys stay as they are.
 */
export function patchPickupPay(doc: Doc, read: PickupPay, now: PickupPay, currency: CurrencyCode): Doc {
  const ids = Object.keys(now.rates).filter((id) => read.rates[id] && !same(driverSide(read.rates[id]), driverSide(now.rates[id])));
  const part = (pay: PickupPay) => partOf(pay, ids, currency) as { pickupPay: { offers: Doc; byCategory: Doc } };
  const next = patchChanged(doc, part(read), part(now), ["pickupPay"]);
  if (samePickupPay(read, now)) return next;
  const stored = isPlain(doc["pickupPay"]) ? doc["pickupPay"] : null;
  const had = isPlain(stored?.["byCategory"]) ? stored["byCategory"] : {};
  const written = next["pickupPay"] as Doc;
  const whole = part(now).pickupPay;
  const fee = (own: RiderFee) => (own.on ? fromMajor(own.amount, currency) : null);
  for (const id of ids) {
    if (isPlain(had[id])) continue;
    const rider = now.rates[id]!.riderFee;
    written["byCategory"] = { ...(isPlain(written["byCategory"]) ? written["byCategory"] : {}), [id]: { ...(whole.byCategory[id] as Doc), riderFee: { live: fee(rider.live), reservation: fee(rider.reservation) } } };
  }
  if (!stored) next["pickupPay"] = { display: "total", offers: whole.offers, byCategory: written["byCategory"] ?? {} };
  return next;
}
