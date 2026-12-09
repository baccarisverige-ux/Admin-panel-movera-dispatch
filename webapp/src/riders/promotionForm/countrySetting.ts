/**
 * P5 + owner country rule (2026-12-09): ONE normal setting `promotions.enabled`, stored in each country's settings
 * document and shown once for the country chosen in the admin top selector. Default OFF in every country, OFF until
 * the accountant answers there. Never a list of countries.
 */
export const PROMOTIONS_SETTING_ID = "promotions.enabled";

type CountryDocument = Record<string, unknown> & { promotions?: unknown };

/** True only when the selected country's document says exactly `promotions.enabled: true`. */
export function promotionsEnabledIn(doc: CountryDocument | null | undefined): boolean {
  const promotions = doc?.promotions;
  return typeof promotions === "object" && promotions !== null && (promotions as { enabled?: unknown }).enabled === true;
}

/** The same document with the switch set; every other field kept. */
export function withPromotionsEnabled<T extends CountryDocument>(doc: T, on: boolean): T & { promotions: { enabled: boolean } } {
  const promotions = typeof doc.promotions === "object" && doc.promotions !== null ? (doc.promotions as Record<string, unknown>) : {};
  return { ...doc, promotions: { ...promotions, enabled: on } };
}
