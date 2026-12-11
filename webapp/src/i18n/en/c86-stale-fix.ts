/** English dictionary, area c86-stale-fix: Pricing › Tips & limits › "Parked cars with an old position" (CountryRules.staleFixMaxMinutes) and the live maps' "Old position · measured X min ago" (contract v0.18.218 contract.json#staleFix; owner "A: stay visible", default 20 min). Add new keys at the end of this file. Merged in ../en.ts. */
export const enC86StaleFix = {
  "{0} Parked cars with an old position": "{0} Parked cars with an old position",
  "A driver app in the background on a phone that stands still sends its last position again. For this many minutes such a parked car stays on the rider's map and gets offers, with the distance from that last point. A car that was moving, or a phone that stops sending, keeps the 5-minute rule. The live map shows “Old position · measured X min ago”.": "A driver app in the background on a phone that stands still sends its last position again. For this many minutes such a parked car stays on the rider's map and gets offers, with the distance from that last point. A car that was moving, or a phone that stops sending, keeps the 5-minute rule. The live map shows “Old position · measured X min ago”.",
  "Old position of a parked car counts for": "Old position of a parked car counts for",
  "{0} Old position of a parked car: must be a whole number of minutes from {1} to {2}.": "{0} Old position of a parked car: must be a whole number of minutes from {1} to {2}.",
  "Old position of a parked car counts for: {0} min → {1} min": "Old position of a parked car counts for: {0} min → {1} min",
  "Old position · measured {0} min ago": "Old position · measured {0} min ago",
} as const;
