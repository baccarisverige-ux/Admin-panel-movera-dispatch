import { useMemo } from "react";
import { useSlice } from "../api/hooks";
import { SLICE_KEY, activeCategories, emptyPricingStore, normalizeStore, type CategoryDef } from "./zonePricing";

/**
 * 0.18.212 (NEW CATEGORIES, section G): every list of ride categories reads the one catalog (live: GET /admin/categories via
 * the pricing slice), so a category added in Pricing appears everywhere without a code change.
 */
export function useCatalogCategories(enabled = true): CategoryDef[] {
  const slice = useSlice<unknown>(SLICE_KEY, emptyPricingStore(), { enabled });
  return useMemo(() => activeCategories(normalizeStore(slice.value)), [slice.value]);
}
