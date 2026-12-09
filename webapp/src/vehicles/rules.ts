import { reviewFeature, type FeatureStatus, type VehicleFeatureId } from "../pricing/newCategories.ts";
import type { SettingsBook } from "../drivers/onboardingSettings.ts";
import type { DemoRecord } from "../api/seed.ts";
import type { DocStatus, Vehicle } from "../drivers/gate.ts";
import { EXPIRY_WARNING_DAYS, docHealth, type DocHealth } from "../fleet/documents.ts";
import { MARKETS, marketOfZone, type MarketId } from "../markets/markets.ts";
import { tr, trx } from "../i18n/core.ts";

/**
 * Vehicles: which car fits which category in each country, the documents and photos of
 * every car, holds with a reason, and what each car earns.
 */

export const VEHICLE_RULES_KEY = "vehicleRules";

export type Fuel = Vehicle["fuel"];
export type CategoryId = Vehicle["category"];

export const FUELS: { id: Fuel; label: string }[] = [
  { id: "petrol", label: "Petrol" },
  { id: "diesel", label: "Diesel" },
  { id: "hybrid", label: "Hybrid" },
  { id: "electric", label: "Electric" },
];

/** A fuel in the admin's language ("Hybrid", "Hybride"). */
export function fuelLabel(id: string): string {
  return trx(FUELS.find((fuel) => fuel.id === id)?.label ?? id);
}

export const CATEGORY_LABELS: Record<CategoryId, string> = { economy: "Movera", comfort: "Comfort", premium: "Premium", priority: "Priority", xl: "Movera XL", electric: "Electric", pet: "Pet", child_seat: "Booster seat", wheelchair: "Wheelchair", premium_electric: "Premium Electric", women_for_women: "Women for women", courier: "Courier", transport: "Transport" };

export type CatRule = { category: CategoryId; on: boolean; minYear: number; minSeats: number; fuels: Fuel[] };
/** v0.18.164 (vehicleRules.maxAge): maxAgeYears rolling, hybridElectricExempt; missing = no age rule. */
export type CountryRules = { categories: CatRule[]; warnDays: number; autoHold: boolean; photosNeeded: boolean; maxAgeYears?: number; hybridElectricExempt?: boolean };

export type PhotoSide = "front" | "back" | "side" | "inside";
export const PHOTO_SIDES: { id: PhotoSide; label: string }[] = [
  { id: "front", label: "Front with plate" },
  { id: "back", label: "Back with plate" },
  { id: "side", label: "Side" },
  { id: "inside", label: "Inside" },
];
export type PhotoState = "waiting" | "approved" | "rejected";
export type Photo = { status: PhotoState; by: string; at: string; note: string };

/** features (0.18.212 DRAFT): per vehicle the reviewed features (ramp or lift, booster seat, pets, fully electric), like documents. */
export type VehicleRules = { draftRev: number; countries: Record<MarketId, CountryRules>; photos: Record<string, Partial<Record<PhotoSide, Photo>>>; features?: Record<string, Partial<Record<string, string>>> };

const ALL_FUELS: Fuel[] = ["petrol", "diesel", "hybrid", "electric"];

function countryDefaults(id: MarketId): CountryRules {
  const base = id === "TN" ? 2012 : id === "FR" ? 2016 : 2015;
  return {
    warnDays: 30,
    autoHold: true,
    photosNeeded: true,
    categories: [
      { category: "economy", on: true, minYear: base, minSeats: 4, fuels: ALL_FUELS },
      { category: "comfort", on: true, minYear: base + 4, minSeats: 4, fuels: ALL_FUELS },
      { category: "premium", on: true, minYear: base + 6, minSeats: 4, fuels: ["hybrid", "electric", "petrol", "diesel"] },
      { category: "priority", on: true, minYear: base, minSeats: 4, fuels: ALL_FUELS },
      { category: "xl", on: true, minYear: base, minSeats: 6, fuels: ALL_FUELS },
      { category: "electric", on: true, minYear: base + 2, minSeats: 4, fuels: ["electric"] },
      { category: "pet", on: true, minYear: base, minSeats: 4, fuels: ALL_FUELS },
    ],
  };
}

export function emptyVehicleRules(): VehicleRules {
  return { draftRev: 1, countries: { SE: countryDefaults("SE"), FR: countryDefaults("FR"), TN: countryDefaults("TN") }, photos: {} };
}

export function normalizeVehicleRules(value: unknown): VehicleRules {
  const base = emptyVehicleRules();
  if (!value || typeof value !== "object") return base;
  const raw = value as Partial<VehicleRules>;
  const countries = { ...base.countries };
  for (const item of MARKETS) {
    const saved = raw.countries?.[item.id];
    if (saved) countries[item.id] = { ...base.countries[item.id], ...saved, categories: base.countries[item.id].categories.map((rule) => ({ ...rule, ...(saved.categories?.find((row) => row.category === rule.category) ?? {}) })) };
  }
  return { draftRev: typeof raw.draftRev === "number" ? raw.draftRev : 1, countries, photos: raw.photos && typeof raw.photos === "object" ? raw.photos : {}, ...(raw.features && typeof raw.features === "object" ? { features: raw.features } : {}) };
}

export type CarFacts = { year: number; seats: number; fuel: Fuel; category: CategoryId };

/** Why a car does not fit a category, or null when it fits. */
export function categoryProblem(car: CarFacts, rule: CatRule): string | null {
  if (!rule.on) return tr("This category is off in the country.");
  if (car.year < rule.minYear) return tr("Built {0}, needs {1} or newer.", [car.year, rule.minYear]);
  if (car.seats < rule.minSeats) return tr("{0} seats, needs {1}.", [car.seats, rule.minSeats]);
  if (!rule.fuels.includes(car.fuel)) return tr("{0} is not allowed.", [fuelLabel(car.fuel)]);
  return null;
}

/** v0.18.164: the car is older than the country's rolling age (hybrid and electric exempt when the toggle is on). */
export function tooOldForAge(car: Pick<CarFacts, "year" | "fuel">, rules: Pick<CountryRules, "maxAgeYears" | "hybridElectricExempt">, now: Date = new Date()): boolean {
  if (rules.maxAgeYears === undefined) return false;
  if (rules.hybridElectricExempt === true && (car.fuel === "hybrid" || car.fuel === "electric")) return false;
  return car.year < now.getUTCFullYear() - rules.maxAgeYears;
}

export function fits(car: CarFacts, rules: CountryRules): CategoryId[] {
  if (tooOldForAge(car, rules)) return [];
  return rules.categories.filter((rule) => !categoryProblem(car, rule)).map((rule) => rule.category);
}

export function countryOfZone(zoneId: string): MarketId {
  return marketOfZone(zoneId)?.id ?? "SE";
}

/** v0.18.161 (carZones.noCountry, owner "Show as errors and must check what happen"): the server said the car has no country. */
export function carHasNoCountry(record: Pick<DemoRecord, "liveNoCountry">): boolean {
  return record.liveNoCountry === true;
}

/**
 * v0.18.161 (contract.json#adminListFilters.carZones; owner 2026-11-25 "Yes, fix it": the admin mixed French and Swedish
 * cars): a car's country. Live: the server's Vehicle.country, else the market of the server's Vehicle.zoneId; never a
 * guess, so null = unknown (shown as unknown, never as SE). Demo: the zone's country as before.
 */
export function carCountryOf(record: Pick<DemoRecord, "zoneId" | "liveVehicleDocs">, live: boolean): MarketId | null {
  if (!live) return countryOfZone(record.zoneId);
  const sent = record.liveVehicleDocs?.country;
  const known = MARKETS.find((item) => item.id === sent)?.id;
  if (known) return known;
  return record.zoneId ? marketOfZone(record.zoneId)?.id ?? null : null;
}

export type CarDoc = { id: "insurance" | "inspection" | "registration"; label: string; expiresAt: string; health: DocHealth; text: string };

/** The car's papers. When the driver uploaded insurance or registration, the worse of the two counts. warnDays: the country's warning days for papers. */
export function carDocs(
  profile: { insuranceExpiresAt: string; inspectionExpiresAt: string; registrationStatus: "in_review" | "approved" | "rejected" },
  driverDocs: Partial<Record<"vehicle_insurance" | "vehicle_registration", { status: DocStatus; expiresAt: string }>>,
  now: number,
  warnDays = EXPIRY_WARNING_DAYS,
): CarDoc[] {
  type Seen = { health: DocHealth; label: string; expiresAt: string };
  const rank: Record<DocHealth, number> = { invalid: 0, expiring: 1, review: 2, valid: 3 };
  // A paper the driver has not uploaded yet does not count against the car's own record.
  const fromDriver = (doc?: { status: DocStatus; expiresAt: string }): Seen | undefined => (doc && doc.status !== "needed" ? { ...docHealth(doc, now, warnDays), expiresAt: doc.expiresAt } : undefined);
  const worse = (a: Seen, b?: Seen) => (b && rank[b.health] < rank[a.health] ? b : a);
  const insurance = worse({ ...docHealth({ status: "approved", expiresAt: profile.insuranceExpiresAt }, now, warnDays), expiresAt: profile.insuranceExpiresAt }, fromDriver(driverDocs.vehicle_insurance));
  const inspection = { ...docHealth({ status: "approved", expiresAt: profile.inspectionExpiresAt }, now, warnDays), expiresAt: profile.inspectionExpiresAt };
  const regStatus: DocStatus = profile.registrationStatus === "approved" ? "approved" : profile.registrationStatus === "rejected" ? "rejected" : "in_review";
  const registration = worse({ ...docHealth({ status: regStatus, expiresAt: "" }, now, warnDays), expiresAt: "" }, fromDriver(driverDocs.vehicle_registration));
  return [
    { id: "insurance", label: tr("Insurance"), expiresAt: insurance.expiresAt, health: insurance.health, text: insurance.label },
    { id: "inspection", label: tr("Inspection"), expiresAt: inspection.expiresAt, health: inspection.health, text: inspection.label },
    { id: "registration", label: tr("Registration and permit"), expiresAt: registration.expiresAt, health: registration.health, text: registration.label },
  ];
}

/** Demo photos until the driver app uploads them: most approved, some waiting, a few rejected. */
export function photosOf(rules: VehicleRules, vehicleId: string): Record<PhotoSide, Photo> {
  const seed = Number(vehicleId.replace(/\D/g, "")) || 0;
  const saved = rules.photos[vehicleId] ?? {};
  const out = {} as Record<PhotoSide, Photo>;
  PHOTO_SIDES.forEach((side, index) => {
    const demo: PhotoState = (seed + index) % 9 === 0 ? "waiting" : (seed + index) % 23 === 0 ? "rejected" : "approved";
    out[side.id] = saved[side.id] ?? { status: demo, by: demo === "approved" ? "nora" : "", at: "", note: demo === "rejected" ? "Plate not readable" : "" };
  });
  return out;
}

export function setPhoto(rules: VehicleRules, vehicleId: string, side: PhotoSide, status: PhotoState, by: string, at: string, note: string): VehicleRules {
  return { ...rules, draftRev: rules.draftRev + 1, photos: { ...rules.photos, [vehicleId]: { ...rules.photos[vehicleId], [side]: { status, by, at, note } } } };
}

/** 0.18.212: an admin approves or rejects one vehicle feature; only approved features let the car drive those categories. */
export function setFeature(rules: VehicleRules, vehicleId: string, feature: VehicleFeatureId, status: FeatureStatus): VehicleRules {
  const current = { features: rules.features?.[vehicleId] ?? {} };
  return { ...rules, draftRev: rules.draftRev + 1, features: { ...rules.features, [vehicleId]: reviewFeature(current, feature, status).features ?? {} } };
}

export type Check = { label: string; ok: boolean; detail: string };

/** Everything that decides if the car can drive, as a checklist. */
export function checks(car: CarFacts, docs: readonly CarDoc[], photos: Record<PhotoSide, Photo>, rules: CountryRules, chosen: CategoryId): Check[] {
  const rule = rules.categories.find((item) => item.category === chosen);
  const problem = rule ? categoryProblem(car, rule) : tr("Unknown category.");
  const list: Check[] = [
    { label: tr("Fits {0}", [trx(CATEGORY_LABELS[chosen])]), ok: !problem, detail: problem ?? tr("{0}, {1} seats, {2}", [car.year, car.seats, fuelLabel(car.fuel).toLowerCase()]) },
    ...docs.map((doc) => ({ label: doc.label, ok: doc.health === "valid" || doc.health === "expiring", detail: doc.text })),
  ];
  if (rules.photosNeeded) {
    const waiting = Object.values(photos).filter((photo) => photo.status !== "approved").length;
    list.push({ label: tr("Photos"), ok: waiting === 0, detail: waiting ? tr("{0} of 4 not approved", [waiting]) : tr("All 4 approved") });
  }
  return list;
}

/** Insurance or inspection expired: with auto hold on, the car should come off the road. */
export function shouldHold(docs: readonly CarDoc[], rules: CountryRules): boolean {
  return rules.autoHold && docs.some((doc) => (doc.id === "insurance" || doc.id === "inspection") && doc.health === "invalid");
}

export type Earnings = { trips: number; completed: number; grossMinor: number; lastTripId: string | null };

/** Trips the car's driver drove, as the car's work. */
export function carEarnings(trips: readonly DemoRecord[], driverId: string | null | undefined): Earnings {
  if (!driverId) return { trips: 0, completed: 0, grossMinor: 0, lastTripId: null };
  const mine = trips.filter((trip) => trip.driverId === driverId);
  const done = mine.filter((trip) => trip.status === "completed");
  return { trips: mine.length, completed: done.length, grossMinor: done.reduce((sum, trip) => sum + (trip.fareOre ?? 0), 0), lastTripId: mine[0]?.id ?? null };
}

export function rulesError(rules: CountryRules): string | null {
  for (const rule of rules.categories) {
    if (!Number.isInteger(rule.minYear) || rule.minYear < 1990 || rule.minYear > 2030) return `${CATEGORY_LABELS[rule.category]}: the year must be 1990 to 2030.`;
    if (!Number.isInteger(rule.minSeats) || rule.minSeats < 1 || rule.minSeats > 9) return `${CATEGORY_LABELS[rule.category]}: seats must be 1 to 9.`;
    if (rule.on && !rule.fuels.length) return `${CATEGORY_LABELS[rule.category]}: allow at least one fuel.`;
  }
  if (!Number.isInteger(rules.warnDays) || rules.warnDays < 1 || rules.warnDays > 120) return "Warn 1 to 120 days before papers expire.";
  return null;
}

/** How many cars gain or lose each category with the draft rules. */
export function rulesImpact(cars: readonly CarFacts[], before: CountryRules, after: CountryRules): { category: CategoryId; before: number; after: number }[] {
  return after.categories.map((rule) => ({
    category: rule.category,
    before: cars.filter((car) => fits(car, before).includes(rule.category)).length,
    after: cars.filter((car) => fits(car, after).includes(rule.category)).length,
  }));
}

/** Contract v0.17.0 §25: the car rules of each country come from its onboarding settings document (vehicles). */
export function withVehicleSettings(rules: VehicleRules, book: SettingsBook): VehicleRules {
  const countries = { ...rules.countries };
  for (const item of MARKETS) {
    const doc = book.countries[item.id]?.document;
    if (!doc) continue;
    countries[item.id] = { ...countries[item.id], warnDays: doc.vehicles.warnDays, autoHold: doc.vehicles.autoHold, photosNeeded: doc.vehicles.photosNeeded, maxAgeYears: doc.vehicles.maxAgeYears, hybridElectricExempt: doc.vehicles.hybridElectricExempt, categories: countries[item.id].categories.map((rule) => ({ ...rule, ...(doc.vehicles.categories.find((row) => row.category === rule.category) ?? {}) }) as CatRule) };
  }
  return { ...rules, countries };
}

/**
 * The car rules a page uses. Live (owner G2 R2/R10, 2026-10-30): only the onboarding config the server holds
 * (GET /admin/config/onboarding?country), never the browser's demo slice; the demo keeps its slice under the settings.
 */
export function effectiveVehicleRules(slice: unknown, book: SettingsBook, live: boolean): VehicleRules {
  return withVehicleSettings(normalizeVehicleRules(live ? null : slice), book);
}

/**
 * Live (owner G2 R1, 2026-10-30): the car's papers as the server has them, registration and insurance with their real
 * status and end date; nothing assumed approved, no inspection the server does not keep.
 */
export function liveCarDocs(documents: readonly { type: string; status: string; expiresAt?: string; renewalOf?: string }[] | undefined, now: number, warnDays = EXPIRY_WARNING_DAYS): CarDoc[] {
  const status: Record<string, DocStatus> = { approved: "approved", in_review: "in_review", rejected: "rejected", expired: "expired" };
  const one = (id: CarDoc["id"], label: string, types: string[]): CarDoc => {
    // v0.18.5 (G2-D1): a renewal never hides the approved paper it renews.
    const doc = [...(documents ?? [])].filter((item) => !item.renewalOf).reverse().find((item) => types.includes(item.type));
    const expiresAt = doc?.expiresAt ? doc.expiresAt.slice(0, 10) : "";
    const health = docHealth({ status: doc ? status[doc.status] ?? "needed" : "needed", expiresAt }, now, warnDays);
    return { id, label, expiresAt, health: health.health, text: health.label };
  };
  return [one("registration", tr("Registration and permit"), ["vehicle_registration"]), one("insurance", tr("Insurance"), ["insurance", "vehicle_insurance"])];
}
