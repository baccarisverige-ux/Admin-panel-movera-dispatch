/** English dictionary, area c24-fleet-country: contract v0.18.109 (server BQ-FLEETCUR, owner 2026-11-15 "a fleet = one country = one currency"): the 409 fleet_other_country text when an admin accepts a fleet invitation (Live › Fleet). Add new keys at the end of this file. Merged in ../en.ts in this order. */
export const enC24FleetCountry = {
  "This driver works in another country. A fleet works in one country only.": "This driver works in another country. A fleet works in one country only.",
  // L-INVITE-GONE-HINT (server 2109321a): Accept refused, 409 joined_other_fleet_since.
  "This invitation can no longer be accepted: the driver joined another fleet after it was sent. Cancel the old invitation first, then the fleet's owner must invite the driver again.": "This invitation can no longer be accepted: the driver joined another fleet after it was sent. Cancel the old invitation first, then the fleet's owner must invite the driver again.",
  // Server #465: Accept refused, 409 invitation_not_linked.
  "This invitation can no longer be accepted: it was sent when the driver could not join this fleet. Cancel the old invitation first, then the fleet's owner must invite the driver again.": "This invitation can no longer be accepted: it was sent when the driver could not join this fleet. Cancel the old invitation first, then the fleet's owner must invite the driver again.",
  "Cannot be accepted: fleet owner's account": "Cannot be accepted: fleet owner's account",
  "Cannot be accepted: the driver is in another fleet": "Cannot be accepted: the driver is in another fleet",
  "Cannot be accepted: driver of another country": "Cannot be accepted: driver of another country",
} as const;
