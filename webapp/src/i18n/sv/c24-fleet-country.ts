/** Swedish dictionary, area c24-fleet-country: contract v0.18.109 (server BQ-FLEETCUR, owner 2026-11-15 "a fleet = one country = one currency"): the 409 fleet_other_country text when an admin accepts a fleet invitation (Live › Fleet). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
export const svC24FleetCountry = {
  "This driver works in another country. A fleet works in one country only.": "Föraren arbetar i ett annat land. Ett åkeri arbetar bara i ett land.",
  // L-INVITE-GONE-HINT (server 2109321a): Accept refused, 409 joined_other_fleet_since.
  "This invitation can no longer be accepted: the driver joined another fleet after it was sent. Cancel the old invitation first, then the fleet's owner must invite the driver again.": "Den här inbjudan kan inte längre accepteras: föraren gick med i en annan flotta efter att den skickades. Avbryt den gamla inbjudan först, sedan måste flottans ägare bjuda in föraren igen.",
  "This invitation can no longer be accepted: it was sent when the driver could not join this fleet. Cancel the old invitation first, then the fleet's owner must invite the driver again.": "Den här inbjudan kan inte längre accepteras: den skickades när föraren inte kunde gå med i den här flottan. Avbryt den gamla inbjudan först, sedan måste flottans ägare bjuda in föraren igen.",
  "Cannot be accepted: fleet owner's account": "Kan inte accepteras: konto för en flottägare",
  "Cannot be accepted: the driver is in another fleet": "Kan inte accepteras: föraren är i en annan flotta",
  "Cannot be accepted: driver of another country": "Kan inte accepteras: föraren hör till ett annat land",
} as const;
