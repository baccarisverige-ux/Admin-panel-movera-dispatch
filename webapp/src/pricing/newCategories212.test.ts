// NEW CATEGORIES (contract 0.18.212 DRAFT, admin part): the 7 new rows (Wheelchair, Booster seat, Pet, Premium Electric,
// Women for women, Courier, Transport) are normal categories: listed from the catalog, start OFF, normal on/off switch,
// per-country settings (min car year, seats, names sv/en/fr) and vehicle features approved like documents.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import fixture from "./fixtures/newCategories0_18_212.json" with { type: "json" };
import { BUILT_IN_CATEGORIES, defaultCategoryPrice, defaultZoneBook, emptyPricingStore, activeCategories } from "./zonePricing.ts";
import {
  NEW_CATEGORY_IDS,
  NEW_KEYS,
  VEHICLE_FEATURES,
  countrySettings,
  setCountrySettings,
  validateCountrySettings,
  isNewCategory,
  reviewFeature,
  approvedFeatures,
  missingFeatures,
  featureStatus,
} from "./newCategories.ts";
import { categoriesOf, catalogChanges, type ServerCategory } from "../live/livePricingOps.ts";
import { calculateFare } from "../data/catalog.ts";
import { vehicleBlock } from "../drivers/gate.ts";
import { eligibleDrivers } from "../trips/rules.ts";
import { contractDefaults, withCatalogRows } from "../drivers/onboardingSettings.ts";

const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ORDER = ["wheelchair", "child_seat", "pet", "premium_electric", "women_for_women", "courier", "transport"];

test("new_rows_listed: the 7 new rows exist in the demo catalog, in the mockup order, keys unchanged", () => {
  assert.deepEqual([...NEW_CATEGORY_IDS], ORDER);
  const ids = activeCategories(emptyPricingStore()).map((category) => category.id);
  for (const id of ORDER) assert.ok(ids.includes(id), `${id} listed`);
  assert.equal(BUILT_IN_CATEGORIES.find((category) => category.id === "child_seat")?.label, "Booster seat");
  for (const id of ORDER) assert.ok(isNewCategory(BUILT_IN_CATEGORIES.find((category) => category.id === id)!), `${id} has the NEW badge`);
  assert.equal(isNewCategory(BUILT_IN_CATEGORIES.find((category) => category.id === "economy")!), false);
});

test("new_rows_start_off: every new key is switched off in every zone; old keys (Pet, Booster seat = child_seat) keep their switch", () => {
  const fresh = ["wheelchair", "premium_electric", "women_for_women", "courier", "transport"];
  assert.deepEqual([...NEW_KEYS], fresh);
  for (const id of fresh) assert.equal(defaultCategoryPrice(id, "SE").enabled, false, id);
  for (const id of ["economy", "pet", "child_seat"]) assert.equal(defaultCategoryPrice(id, "SE").enabled, true, id);
  const book = defaultZoneBook("Z001");
  for (const id of fresh) assert.equal(book.prices[id]?.enabled, false, `${id} off in Z001`);
});

test("no_locks: Women for women and Courier have a normal switch (no legal gate field anywhere)", () => {
  const all = JSON.stringify(fixture) + src("pricing/newCategories.ts") + src("pricing/CategoryManager.tsx");
  assert.doesNotMatch(all, /legalGate|legal_gate|womenForWomen\.approved|Waits lawyer/);
  assert.doesNotMatch(all, /gender/i);
});

test("country_settings: defaults per country, own values per country, validated", () => {
  const store = emptyPricingStore();
  const premiumElectric = store.categories.find((category) => category.id === "premium_electric")!;
  const se = countrySettings(premiumElectric, "SE");
  assert.equal(se.minCarYear, 2021);
  assert.equal(se.name.sv, "Premium El");
  // FR has no own values: defaults = the category's seats, names from label, year = same as Premium's default.
  const fr = countrySettings(premiumElectric, "FR");
  assert.equal(fr.seats, 4);
  assert.equal(fr.name.en, "Premium Electric");
  assert.equal(typeof fr.minCarYear, "number");
  const next = setCountrySettings(store, "premium_electric", "FR", { ...fr, minCarYear: 2022, seats: 3, name: { sv: "Premium El", en: "Premium Electric", fr: "Premium Électrique" } });
  assert.equal(next.error, undefined);
  const saved = next.store.categories.find((category) => category.id === "premium_electric")!;
  assert.equal(countrySettings(saved, "FR").minCarYear, 2022);
  assert.equal(countrySettings(saved, "SE").minCarYear, 2021, "Sweden unchanged");
  assert.equal(next.store.draftRev, store.draftRev + 1);
  assert.ok(validateCountrySettings({ ...fr, minCarYear: 1980 }));
  assert.ok(validateCountrySettings({ ...fr, seats: 0 }));
  assert.ok(validateCountrySettings({ ...fr, name: { ...fr.name, fr: " " } }));
  assert.equal(validateCountrySettings(fr), null);
});

test("live_catalog_fields: the server's new fields are read and the country settings are sent back on edit", () => {
  const server: ServerCategory[] = fixture.categories.map((category) => ({ ...category, ...(category.id === "courier" ? { countries: fixture.countries.SE.courier ? { SE: fixture.countries.SE.courier } : {} } : {}) }));
  const list = categoriesOf(server);
  const courier = list.find((category) => category.id === "courier")!;
  assert.equal(courier.isNew, true);
  assert.equal(countrySettings(courier, "SE").name.sv, "Bud");
  assert.deepEqual(list.find((category) => category.id === "wheelchair")!.requires, ["wheelchair_access"]);
  const edited = list.map((category) => (category.id === "courier" ? { ...category, countries: { ...category.countries, FR: { minCarYear: 2016, seats: 2, name: { sv: "Bud", en: "Courier", fr: "Coursier" } } } } : category));
  const changes = catalogChanges(list, edited);
  assert.deepEqual(changes.map((change) => [change.kind, change.category.id]), [["edit", "courier"]]);
});

test("feature_approval: vehicle features count only once approved, like documents", () => {
  assert.deepEqual(VEHICLE_FEATURES.map((feature) => feature.id), ["wheelchair_access", "booster_seat", "pets_ok", "fully_electric"]);
  const vehicle = { features: { ...fixture.vehicleExample.features } } as { features: Record<string, string> };
  assert.deepEqual(approvedFeatures(vehicle), ["booster_seat"]);
  assert.equal(featureStatus(vehicle, "fully_electric"), "needed");
  const approved = reviewFeature(vehicle, "wheelchair_access", "approved");
  assert.deepEqual(approvedFeatures(approved).sort(), ["booster_seat", "wheelchair_access"]);
  assert.equal(featureStatus(vehicle, "wheelchair_access"), "in_review", "the old vehicle is not changed");
  const wheelchair = BUILT_IN_CATEGORIES.find((category) => category.id === "wheelchair")!;
  assert.deepEqual(missingFeatures(wheelchair, vehicle), ["wheelchair_access"], "pending does not count");
  assert.deepEqual(missingFeatures(wheelchair, approved), []);
  const rejected = reviewFeature(approved, "wheelchair_access", "rejected");
  assert.deepEqual(missingFeatures(wheelchair, rejected), ["wheelchair_access"], "rejected does not count");
});

test("all_categories_listed: no hard-coded category lists left (section G)", () => {
  assert.doesNotMatch(src("riders/PromoBuilder.tsx"), /const CATEGORIES = \[/);
  assert.doesNotMatch(src("drivers/gate.ts"), /category: "economy" \|/);
  assert.doesNotMatch(src("trips/rules.ts"), /category: "economy" \|/);
  assert.doesNotMatch(src("data/catalog.ts"), /type FareCategoryId = "economy" \|/);
  // A new key goes through the demo models without a type cast or a crash.
  assert.ok(calculateFare("courier", 5, 10) > 0);
  assert.equal(vehicleBlock({ year: 2020, seats: 4, fuel: "petrol", category: "wheelchair" }), "Wheelchair needs an approved ramp or lift.");
  assert.equal(vehicleBlock({ year: 2020, seats: 4, fuel: "petrol", category: "wheelchair", features: { wheelchair_access: "approved" } }), null);
  const trip = { id: "t1", status: "searching" as const, category: "transport", fareOre: 1000, ruleVersion: "v1", driverId: null };
  assert.deepEqual(eligibleDrivers(trip, [{ id: "d1", name: "A", status: "active", category: "transport" }]).map((driver) => driver.id), ["d1"]);
  // Which car fits (onboarding): one row per category, new rows included and switched off.
  const rules = withCatalogRows(contractDefaults().SE.vehicles.categories, activeCategories(emptyPricingStore()).map((category) => category.id), 2015);
  assert.equal(rules.find((rule) => rule.category === "economy")?.on, true, "old rows kept as they are");
  for (const id of ["wheelchair", "premium_electric", "women_for_women", "courier", "transport"]) {
    const row = rules.find((rule) => rule.category === id);
    assert.ok(row, `${id} in Which car fits`);
    assert.equal(row!.on, false);
  }
});
