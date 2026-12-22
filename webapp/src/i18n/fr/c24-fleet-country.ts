/** French dictionary, area c24-fleet-country: contract v0.18.109 (server BQ-FLEETCUR, owner 2026-11-15 "a fleet = one country = one currency"): the 409 fleet_other_country text when an admin accepts a fleet invitation (Live › Fleet). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
export const frC24FleetCountry = {
  "This driver works in another country. A fleet works in one country only.": "Ce chauffeur travaille dans un autre pays. Une flotte travaille dans un seul pays.",
  // L-INVITE-GONE-HINT (server 2109321a): Accept refused, 409 joined_other_fleet_since.
  "This invitation can no longer be accepted: the driver joined another fleet after it was sent. Cancel the old invitation first, then the fleet's owner must invite the driver again.": "Cette invitation ne peut plus être acceptée : le chauffeur a rejoint une autre flotte après son envoi. Annulez d'abord l'ancienne invitation, puis le propriétaire de la flotte doit inviter de nouveau le chauffeur.",
  "This invitation can no longer be accepted: it was sent when the driver could not join this fleet. Cancel the old invitation first, then the fleet's owner must invite the driver again.": "Cette invitation ne peut plus être acceptée : elle a été envoyée quand le chauffeur ne pouvait pas rejoindre cette flotte. Annulez d'abord l'ancienne invitation, puis le propriétaire de la flotte doit inviter de nouveau le chauffeur.",
  "Cannot be accepted: fleet owner's account": "Ne peut pas être acceptée : compte d'un propriétaire de flotte",
  "Cannot be accepted: the driver is in another fleet": "Ne peut pas être acceptée : le chauffeur est dans une autre flotte",
  "Cannot be accepted: driver of another country": "Ne peut pas être acceptée : le chauffeur est d'un autre pays",
} as const;
