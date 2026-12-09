/**
 * NEW CATEGORIES (contract 0.18.212 DRAFT, owner 2026-12-09 "It's only new categories and admin can set its prices etc."):
 * Wheelchair, Booster seat (= the existing child_seat key), Pet (existing key), Premium Electric, Women for women, Courier
 * and Transport are normal categories. Each starts switched off in every zone; the admin turns it on with the normal switch.
 * Per country (the country chosen at the top): oldest car year, seats and the name in sv / en / fr.
 * Vehicle features (ramp or lift, booster seat, pets, fully electric) count only once an admin approved them, like documents.
 * The field shapes come from fixtures/newCategories0_18_212.json until the contract PR is merged.
 */
import type { MarketId } from "../markets/markets.ts";
import type { CategoryDef, CategoryLines, PricingStore } from "./zonePricing.ts";
import fixture from "./fixtures/newCategories0_18_212.json" with { type: "json" };

export type CountryCategory = { minCarYear: number; seats: number; name: CategoryLines };
export type VehicleFeatureId = "wheelchair_access" | "booster_seat" | "pets_ok" | "fully_electric";
export type FeatureStatus = "needed" | "in_review" | "approved" | "rejected";

/** The 7 rows, in the order the approved mockup lists them (newcat-admin-category-rows-v3). */
export const NEW_CATEGORY_IDS: readonly string[] = fixture.categories.map((category) => category.id);

/** The keys that did not exist before 0.18.212 (Pet = pet and Booster seat = child_seat are older keys, Rule 21). */
export const NEW_KEYS = ["wheelchair", "premium_electric", "women_for_women", "courier", "transport"] as const;

export const VEHICLE_FEATURES: readonly { id: VehicleFeatureId; label: string; categories: readonly string[] }[] = fixture.vehicleFeatures as { id: VehicleFeatureId; label: string; categories: string[] }[];

export const CAR_YEAR_LIMITS = [1990, 2030] as const;
export const SEAT_LIMITS = [1, 9] as const;
const NAME_MAX = 24;

/** Oldest car year when the country has no own value (Premium Electric = same as Premium, owner "Yes set in admin"). */
const DEFAULT_YEAR: Record<MarketId, number> = { SE: 2015, FR: 2016, TN: 2012 };
const YEAR_LIFT: Record<string, number> = { comfort: 4, premium: 6, premium_electric: 6, electric: 2 };

/** The fixture's own rows (for the demo catalog): label, lines, seats, requires. */
export function newCategoryDefs(): CategoryDef[] {
  const countries = fixture.countries as Partial<Record<MarketId, Record<string, CountryCategory>>>;
  return fixture.categories.map((item) => {
    const own: Partial<Record<MarketId, CountryCategory>> = {};
    for (const [country, rows] of Object.entries(countries) as [MarketId, Record<string, CountryCategory>][]) if (rows[item.id]) own[country] = structuredClone(rows[item.id]!);
    return {
      id: item.id,
      label: item.label,
      line: item.line.en,
      lines: { ...item.line },
      seats: item.seats,
      builtIn: true,
      archived: null,
      isNew: true,
      requires: [...item.requires] as VehicleFeatureId[],
      ...(Object.keys(own).length ? { countries: own } : {}),
    };
  });
}

export function isNewCategory(category: Pick<CategoryDef, "isNew">): boolean {
  return category.isNew === true;
}

/** The category's settings in one country: the country's own values, else defaults from the catalog row. */
export function countrySettings(category: CategoryDef, country: MarketId): CountryCategory {
  const own = category.countries?.[country];
  if (own) return structuredClone(own);
  return {
    minCarYear: DEFAULT_YEAR[country] + (YEAR_LIFT[category.id] ?? 0),
    seats: category.seats,
    name: { sv: category.label, en: category.label, fr: category.label },
  };
}

export function validateCountrySettings(value: CountryCategory): string | null {
  if (!Number.isInteger(value.minCarYear) || value.minCarYear < CAR_YEAR_LIMITS[0] || value.minCarYear > CAR_YEAR_LIMITS[1]) return "Car year: 1990 to 2030.";
  if (!Number.isInteger(value.seats) || value.seats < SEAT_LIMITS[0] || value.seats > SEAT_LIMITS[1]) return "Seats: 1 to 9.";
  for (const code of ["sv", "en", "fr"] as const) {
    const name = value.name[code]?.trim() ?? "";
    if (!name) return "Write the name in Swedish, English and French.";
    if (name.length > NAME_MAX) return "Keep the name to 24 letters or fewer.";
  }
  return null;
}

/** Saves one country's settings of a category in the draft (other countries unchanged). */
export function setCountrySettings(store: PricingStore, categoryId: string, country: MarketId, value: CountryCategory): { store: PricingStore; error?: string } {
  if (!store.categories.some((item) => item.id === categoryId)) return { store, error: "Category not found." };
  const error = validateCountrySettings(value);
  if (error) return { store, error };
  const clean: CountryCategory = { minCarYear: value.minCarYear, seats: value.seats, name: { sv: value.name.sv.trim(), en: value.name.en.trim(), fr: value.name.fr.trim() } };
  return {
    store: {
      ...store,
      draftRev: store.draftRev + 1,
      categories: store.categories.map((item) => (item.id === categoryId ? { ...item, countries: { ...item.countries, [country]: clean } } : item)),
    },
  };
}

/** A vehicle's feature, reviewed like a document. */
export type FeatureHolder = { features?: Partial<Record<string, string>> };

export function featureStatus(vehicle: FeatureHolder, id: VehicleFeatureId): FeatureStatus {
  const status = vehicle.features?.[id];
  return status === "in_review" || status === "approved" || status === "rejected" ? status : "needed";
}

export function reviewFeature<T extends FeatureHolder>(vehicle: T, id: VehicleFeatureId, status: FeatureStatus): T {
  return { ...vehicle, features: { ...vehicle.features, [id]: status } };
}

/** Only approved features count (pending and rejected never do: never a fallback, Fable I.2/I.3). */
export function approvedFeatures(vehicle: FeatureHolder): VehicleFeatureId[] {
  return VEHICLE_FEATURES.map((feature) => feature.id).filter((id) => featureStatus(vehicle, id) === "approved");
}

/** The features a category needs that the vehicle has not had approved. */
export function missingFeatures(category: Pick<CategoryDef, "requires">, vehicle: FeatureHolder): VehicleFeatureId[] {
  const approved = new Set(approvedFeatures(vehicle));
  return (category.requires ?? []).filter((id) => !approved.has(id));
}

/** Features a category needs, by id (for models that only know the category key). */
export function requiredFeatures(categoryId: string): VehicleFeatureId[] {
  return VEHICLE_FEATURES.filter((feature) => feature.categories.includes(categoryId)).map((feature) => feature.id);
}
