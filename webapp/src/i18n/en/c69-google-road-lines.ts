/** English dictionary, area c69-google-road-lines: Google road lines (contract v0.18.171 contract.json#googleRoadLines; owner 2026-11-27 "Google on key screens"): the Live traffic card rows, Settings › Google budget and the server's system_health:google_routes_budget alert. Add new keys at the end of this file. Merged in ../en.ts in this order. */
export const enC69GoogleRoadLines = {
  "Google road lines": "Google road lines",
  "Max Google calls per trip": "Max Google calls per trip",
  "The price counts as 1 of these calls. 4 is the most; you can only lower it.": "The price counts as 1 of these calls. 4 is the most; you can only lower it.",
  "Google budget": "Google budget",
  "One daily budget for all countries: prices (quotes) first, road lines get the rest. Over it, prices and lines use the estimate until tomorrow (Los Angeles midnight).": "One daily budget for all countries: prices (quotes) first, road lines get the rest. Over it, prices and lines use the estimate until tomorrow (Los Angeles midnight).",
  "Keep this at or below your Google Cloud daily quota.": "Keep this at or below your Google Cloud daily quota.",
  "Could not read the Google budget. Try again.": "Could not read the Google budget. Try again.",
  "Daily limit (Google calls)": "Daily limit (Google calls)",
  "Quotes per day": "Quotes per day",
  "Road lines per day": "Road lines per day",
  "Today {0}: {1} quotes, {2} road lines ({3} of {4} Google calls used).": "Today {0}: {1} quotes, {2} road lines ({3} of {4} Google calls used).",
  "Only an admin who covers every country can change the Google budget.": "Only an admin who covers every country can change the Google budget.",
  "Save Google budget": "Save Google budget",
  "Saved. The server uses it at once.": "Saved. The server uses it at once.",
  "Daily limit: a whole number from 100 to 100000.": "Daily limit: a whole number from 100 to 100000.",
  "Quotes per day: a whole number from 0.": "Quotes per day: a whole number from 0.",
  "Quotes per day cannot be above the daily limit.": "Quotes per day cannot be above the daily limit.",
  "Only an admin who covers every country can change the Google budget (403 not_all_countries).": "Only an admin who covers every country can change the Google budget (403 not_all_countries).",
  "The server refused these numbers: quotes per day cannot be above the daily limit (400 invalid_budget).": "The server refused these numbers: quotes per day cannot be above the daily limit (400 invalid_budget).",
  "Google Routes daily limit reached ({0} calls): prices and road lines are estimated until midnight Pacific time": "Google Routes daily limit reached ({0} calls): prices and road lines are estimated until midnight Pacific time",
  "Google road lines used their daily share ({0} calls): driver lines are estimated until midnight Pacific time": "Google road lines used their daily share ({0} calls): driver lines are estimated until midnight Pacific time",
  "Today {0}: {1} price calls, {2} road-line calls (all countries)": "Today {0}: {1} price calls, {2} road-line calls (all countries)",
  // route-eta-2026-12-01 (owner "More Google calls"): the re-route allowance per trip.
  "Extra re-routes per trip": "Extra re-routes per trip",
  "Re-routes when the driver leaves the route or drives the wrong way, on top of the calls above. 0 to 20; 8 by default.": "Re-routes when the driver leaves the route or drives the wrong way, on top of the calls above. 0 to 20; 8 by default.",
  // route-eta-2026-12-01 (Fable review): the notes say the separate allowance and no straight line.
  "The price and the drive to the pickup count here. 4 is the most; you can only lower it. Re-routes use the extra allowance above.": "The price and the drive to the pickup count here. 4 is the most; you can only lower it. Re-routes use the extra allowance above.",
  "The price, the drive to the pickup, then the re-routes allowed above. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.": "The price, the drive to the pickup, then the re-routes allowed above. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.",
  // route-eta-2026-12-01 (review round 2): the nearest driver in km, never client minutes.
  "Nearest: {0} · {1} km": "Nearest: {0} · {1} km",
  // Review round 3: live dispatch shows km, never 24 km/h minutes.
  "Send an exclusive offer for {0} to {1}, {2} km away.": "Send an exclusive offer for {0} to {1}, {2} km away.",
  "{0} · {1} km{2}": "{0} · {1} km{2}",
  // Fable round 6: maxCallsPerTrip is the trip's safety ceiling (10-50, default 20).
  "Max Google calls per trip (safety ceiling)": "Max Google calls per trip (safety ceiling)",
  "Re-routes per trip when the driver leaves the route or drives the wrong way. The first route of each leg (also a new driver's) is always allowed. 0 to 20; 8 by default.": "Re-routes per trip when the driver leaves the route or drives the wrong way. The first route of each leg (also a new driver's) is always allowed. 0 to 20; 8 by default.",
  "A safety ceiling on all of one trip's Google calls (the price, every first route, every re-route). It never stops a normal trip, only a runaway one. 10 to 50; 20 by default.": "A safety ceiling on all of one trip's Google calls (the price, every first route, every re-route). It never stops a normal trip, only a runaway one. 10 to 50; 20 by default.",
  "The price, the first route of each leg (always), then the re-routes allowed above, all under the safety ceiling and the daily budget. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.": "The price, the first route of each leg (always), then the re-routes allowed above, all under the safety ceiling and the daily budget. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.",
  // Fable round 7: the re-route row is "Re-routes per trip" (the old key stays for history).
  "Re-routes per trip": "Re-routes per trip",
} as const;
