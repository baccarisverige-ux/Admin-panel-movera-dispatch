/** Job 1 section J (R7): the rider's saved ride profile, read-only in admin (contract 0.18.208 rideProfile; default personal). */
export type RideProfile = "personal" | "business";
export function rideProfileOf(rider: { rideProfile?: RideProfile | null } | null | undefined): RideProfile {
  return rider?.rideProfile === "business" ? "business" : "personal";
}
export const rideProfileText = (p: RideProfile): "Personal" | "Business" => (p === "business" ? "Business" : "Personal");
