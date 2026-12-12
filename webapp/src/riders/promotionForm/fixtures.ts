/**
 * Fixture data until the real reads exist (b3 groups from Lane C job 1, results from the engine routes, media from the
 * Home cards uploader). Shapes follow the interfaces in PROMOTIONS-STEPS-S2 J1.
 */
export type FixtureGroup = { id: string; name: string; riders: number };
export const FIXTURE_GROUPS: readonly FixtureGroup[] = [
  { id: "g-new", name: "New riders", riders: 1_240 },
  { id: "g-gold", name: "Gold riders", riders: 312 },
  { id: "g-inactive", name: "Inactive 30 days", riders: 2_870 },
];

export const FIXTURE_RIDE_TYPES: readonly { id: string; name: string }[] = [
  { id: "movera", name: "Movera" },
  { id: "comfort", name: "Comfort" },
  { id: "xl", name: "XL" },
];

export type FixtureMedia = { id: string; name: string; kind: "picture" | "video" };
export const FIXTURE_MEDIA: readonly FixtureMedia[] = [
  { id: "m-snow", name: "snow-city.jpg", kind: "picture" },
  { id: "m-lights", name: "winter-lights.mp4", kind: "video" },
];

export type FixtureResult = {
  id: string;
  name: string;
  reached: number;
  rides: number;
  discountPaidMinor: number;
  heldMinor: number;
  totalBudgetMinor: number;
  designs: { id: string; views: number; taps: number }[];
};
export const FIXTURE_RESULTS: readonly FixtureResult[] = [
  { id: "P-WINTER", name: "Winter welcome", reached: 412, rides: 688, discountPaidMinor: 1_894_000, heldMinor: 0, totalBudgetMinor: 5_000_000, designs: [{ id: "d1", views: 6_100, taps: 702 }, { id: "d2", views: 3_110, taps: 332 }] },
  { id: "P-GOLD", name: "Gold riders", reached: 190, rides: 455, discountPaidMinor: 2_480_000, heldMinor: 40_000, totalBudgetMinor: 4_000_000, designs: [{ id: "d1", views: 2_004, taps: 188 }] },
];

export const FIXTURE_USED_CODES: readonly string[] = ["SUMMER10", "GOLD15"];
