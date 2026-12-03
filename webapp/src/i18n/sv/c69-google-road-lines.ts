/** Swedish dictionary, area c69-google-road-lines: Google road lines (contract v0.18.171 contract.json#googleRoadLines; owner 2026-11-27 "Google on key screens"): the Live traffic card rows, Settings › Google budget and the server's system_health:google_routes_budget alert. Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC69GoogleRoadLines } from "../en/c69-google-road-lines.ts";

export const svC69GoogleRoadLines: Record<keyof typeof enC69GoogleRoadLines, string> = {
  "Google road lines": "Vägar från Google",
  "Max Google calls per trip": "Max Google-anrop per resa",
  "The price counts as 1 of these calls. 4 is the most; you can only lower it.": "Priset räknas som 1 av dessa anrop. 4 är max; du kan bara sänka det.",
  "Google budget": "Google-budget",
  "One daily budget for all countries: prices (quotes) first, road lines get the rest. Over it, prices and lines use the estimate until tomorrow (Los Angeles midnight).": "En daglig budget för alla länder: priser (offerter) först, vägarna får resten. Över den används uppskattningen för priser och linjer till i morgon (midnatt i Los Angeles).",
  "Keep this at or below your Google Cloud daily quota.": "Håll detta på eller under din dagliga kvot i Google Cloud.",
  "Could not read the Google budget. Try again.": "Kunde inte läsa Google-budgeten. Försök igen.",
  "Daily limit (Google calls)": "Daglig gräns (Google-anrop)",
  "Quotes per day": "Offerter per dag",
  "Road lines per day": "Vägar per dag",
  "Today {0}: {1} quotes, {2} road lines ({3} of {4} Google calls used).": "Idag {0}: {1} offerter, {2} vägar ({3} av {4} Google-anrop använda).",
  "Only an admin who covers every country can change the Google budget.": "Endast en admin som täcker alla länder kan ändra Google-budgeten.",
  "Save Google budget": "Spara Google-budget",
  "Saved. The server uses it at once.": "Sparat. Servern använder det direkt.",
  "Daily limit: a whole number from 100 to 100000.": "Daglig gräns: ett heltal från 100 till 100000.",
  "Quotes per day: a whole number from 0.": "Offerter per dag: ett heltal från 0.",
  "Quotes per day cannot be above the daily limit.": "Offerter per dag kan inte vara över den dagliga gränsen.",
  "Only an admin who covers every country can change the Google budget (403 not_all_countries).": "Endast en admin som täcker alla länder kan ändra Google-budgeten (403 not_all_countries).",
  "The server refused these numbers: quotes per day cannot be above the daily limit (400 invalid_budget).": "Servern avvisade siffrorna: offerter per dag kan inte vara över den dagliga gränsen (400 invalid_budget).",
  "Google Routes daily limit reached ({0} calls): prices and road lines are estimated until midnight Pacific time": "Google Routes dagliga gräns nådd ({0} anrop): priser och vägar uppskattas till midnatt Stillahavstid",
  "Google road lines used their daily share ({0} calls): driver lines are estimated until midnight Pacific time": "Vägarna från Google har använt sin dagliga andel ({0} anrop): förarens linjer uppskattas till midnatt Stillahavstid",
  "Today {0}: {1} price calls, {2} road-line calls (all countries)": "Idag {0}: {1} prisanrop, {2} väganrop (alla länder)",
  // route-eta-2026-12-01 (owner "More Google calls"): the re-route allowance per trip.
  "Extra re-routes per trip": "Extra omdirigeringar per resa",
  "Re-routes when the driver leaves the route or drives the wrong way, on top of the calls above. 0 to 20; 8 by default.": "Omdirigeringar när föraren lämnar rutten eller kör åt fel håll, utöver anropen ovan. 0 till 20; 8 som standard.",
  // route-eta-2026-12-01 (Fable review): the notes say the separate allowance and no straight line.
  "The price and the drive to the pickup count here. 4 is the most; you can only lower it. Re-routes use the extra allowance above.": "Priset och körningen till upphämtningen räknas här. 4 är max; du kan bara sänka det. Omdirigeringar använder den extra kvoten ovan.",
  "The price, the drive to the pickup, then the re-routes allowed above. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.": "Priset, körningen till upphämtningen och sedan omdirigeringarna som tillåts ovan. Svarar inte Google ritas ingen väg (aldrig en rak linje) och admins får ett larm.",
  // route-eta-2026-12-01 (review round 2): the nearest driver in km, never client minutes.
  "Nearest: {0} · {1} km": "Närmast: {0} · {1} km",
  // Review round 3: live dispatch shows km, never 24 km/h minutes.
  "Send an exclusive offer for {0} to {1}, {2} km away.": "Skicka ett exklusivt erbjudande för {0} till {1}, {2} km bort.",
  "{0} · {1} km{2}": "{0} · {1} km{2}",
  // Fable round 6: maxCallsPerTrip is the trip's safety ceiling (10-50, default 20).
  "Max Google calls per trip (safety ceiling)": "Max Google-anrop per resa (säkerhetstak)",
  "Re-routes per trip when the driver leaves the route or drives the wrong way. The first route of each leg (also a new driver's) is always allowed. 0 to 20; 8 by default.": "Omdirigeringar per resa när föraren lämnar rutten eller kör åt fel håll. Första rutten för varje sträcka (även en ny förares) tillåts alltid. 0 till 20; 8 som standard.",
  "A safety ceiling on all of one trip's Google calls (the price, every first route, every re-route). It never stops a normal trip, only a runaway one. 10 to 50; 20 by default.": "Ett säkerhetstak för alla en resas Google-anrop (priset, varje första rutt, varje omdirigering). Det stoppar aldrig en vanlig resa, bara en som skenar. 10 till 50; 20 som standard.",
  "The price, the first route of each leg (always), then the re-routes allowed above, all under the safety ceiling and the daily budget. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.": "Priset, första rutten för varje sträcka (alltid), sedan omdirigeringarna ovan, allt under säkerhetstaket och dagsbudgeten. Om Google inte svarar ritas ingen väglinje (aldrig en rak linje) och administratörer får ett larm.",
  // Fable round 7: the re-route row is "Re-routes per trip" (the old key stays for history).
  "Re-routes per trip": "Omdirigeringar per resa",
};
