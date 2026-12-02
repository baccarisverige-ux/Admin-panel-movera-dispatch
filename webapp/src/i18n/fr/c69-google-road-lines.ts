/** French dictionary, area c69-google-road-lines: Google road lines (contract v0.18.171 contract.json#googleRoadLines; owner 2026-11-27 "Google on key screens"): the Live traffic card rows, Settings › Google budget and the server's system_health:google_routes_budget alert. Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC69GoogleRoadLines } from "../en/c69-google-road-lines.ts";

export const frC69GoogleRoadLines: Record<keyof typeof enC69GoogleRoadLines, string> = {
  "Google road lines": "Tracés routiers Google",
  "Max Google calls per trip": "Appels Google max par course",
  "The price counts as 1 of these calls. 4 is the most; you can only lower it.": "Le prix compte pour 1 de ces appels. 4 est le maximum ; vous pouvez seulement le baisser.",
  "Google budget": "Budget Google",
  "One daily budget for all countries: prices (quotes) first, road lines get the rest. Over it, prices and lines use the estimate until tomorrow (Los Angeles midnight).": "Un budget quotidien pour tous les pays : les prix (devis) d'abord, les tracés routiers reçoivent le reste. Au-delà, prix et tracés utilisent l'estimation jusqu'à demain (minuit à Los Angeles).",
  "Keep this at or below your Google Cloud daily quota.": "Gardez cette valeur égale ou inférieure à votre quota quotidien Google Cloud.",
  "Could not read the Google budget. Try again.": "Impossible de lire le budget Google. Réessayez.",
  "Daily limit (Google calls)": "Limite quotidienne (appels Google)",
  "Quotes per day": "Devis par jour",
  "Road lines per day": "Tracés routiers par jour",
  "Today {0}: {1} quotes, {2} road lines ({3} of {4} Google calls used).": "Aujourd'hui {0} : {1} devis, {2} tracés routiers ({3} sur {4} appels Google utilisés).",
  "Only an admin who covers every country can change the Google budget.": "Seul un admin qui couvre tous les pays peut modifier le budget Google.",
  "Save Google budget": "Enregistrer le budget Google",
  "Saved. The server uses it at once.": "Enregistré. Le serveur l'utilise tout de suite.",
  "Daily limit: a whole number from 100 to 100000.": "Limite quotidienne : un nombre entier de 100 à 100000.",
  "Quotes per day: a whole number from 0.": "Devis par jour : un nombre entier à partir de 0.",
  "Quotes per day cannot be above the daily limit.": "Les devis par jour ne peuvent pas dépasser la limite quotidienne.",
  "Only an admin who covers every country can change the Google budget (403 not_all_countries).": "Seul un admin qui couvre tous les pays peut modifier le budget Google (403 not_all_countries).",
  "The server refused these numbers: quotes per day cannot be above the daily limit (400 invalid_budget).": "Le serveur a refusé ces valeurs : les devis par jour ne peuvent pas dépasser la limite quotidienne (400 invalid_budget).",
  "Google Routes daily limit reached ({0} calls): prices and road lines are estimated until midnight Pacific time": "Limite quotidienne Google Routes atteinte ({0} appels) : les prix et les tracés routiers sont estimés jusqu'à minuit, heure du Pacifique",
  "Google road lines used their daily share ({0} calls): driver lines are estimated until midnight Pacific time": "Les tracés routiers Google ont utilisé leur part du jour ({0} appels) : les tracés du chauffeur sont estimés jusqu'à minuit, heure du Pacifique",
  "Today {0}: {1} price calls, {2} road-line calls (all countries)": "Aujourd'hui {0} : {1} appels pour les prix, {2} appels pour les tracés routiers (tous les pays)",
  // route-eta-2026-12-01 (owner "More Google calls"): the re-route allowance per trip.
  "Extra re-routes per trip": "Recalculs en plus par course",
  "Re-routes when the driver leaves the route or drives the wrong way, on top of the calls above. 0 to 20; 8 by default.": "Recalculs quand le chauffeur quitte l'itinéraire ou roule dans le mauvais sens, en plus des appels ci-dessus. 0 à 20 ; 8 par défaut.",
  // route-eta-2026-12-01 (Fable review): the notes say the separate allowance and no straight line.
  "The price and the drive to the pickup count here. 4 is the most; you can only lower it. Re-routes use the extra allowance above.": "Le prix et le trajet jusqu'à la prise en charge comptent ici. 4 au maximum ; vous pouvez seulement baisser. Les recalculs utilisent le quota en plus ci-dessus.",
  "The price, the drive to the pickup, then the re-routes allowed above. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.": "Le prix, le trajet jusqu'à la prise en charge, puis les recalculs autorisés ci-dessus. Si Google ne répond pas, aucun itinéraire n'est tracé (jamais une ligne droite) et les admins reçoivent une alerte.",
  // route-eta-2026-12-01 (review round 2): the nearest driver in km, never client minutes.
  "Nearest: {0} · {1} km": "Le plus proche : {0} · {1} km",
  // Review round 3: live dispatch shows km, never 24 km/h minutes.
  "Send an exclusive offer for {0} to {1}, {2} km away.": "Envoyer une offre exclusive pour {0} à {1}, à {2} km.",
  "{0} · {1} km{2}": "{0} · {1} km{2}",
  // Fable round 6: maxCallsPerTrip is the trip's safety ceiling (10-50, default 20).
  "Max Google calls per trip (safety ceiling)": "Appels Google max par course (plafond de sécurité)",
  "Re-routes per trip when the driver leaves the route or drives the wrong way. The first route of each leg (also a new driver's) is always allowed. 0 to 20; 8 by default.": "Recalculs par course quand le chauffeur quitte l'itinéraire ou roule dans le mauvais sens. Le premier itinéraire de chaque étape (aussi celui d'un nouveau chauffeur) est toujours autorisé. 0 à 20 ; 8 par défaut.",
  "A safety ceiling on all of one trip's Google calls (the price, every first route, every re-route). It never stops a normal trip, only a runaway one. 10 to 50; 20 by default.": "Un plafond de sécurité sur tous les appels Google d'une course (le prix, chaque premier itinéraire, chaque recalcul). Il n'arrête jamais une course normale, seulement une course qui s'emballe. 10 à 50 ; 20 par défaut.",
  "The price, the first route of each leg (always), then the re-routes allowed above, all under the safety ceiling and the daily budget. If Google does not answer, no road line is drawn (never a straight line) and admins get an alert.": "Le prix, le premier itinéraire de chaque étape (toujours), puis les recalculs autorisés ci-dessus, le tout sous le plafond de sécurité et le budget du jour. Si Google ne répond pas, aucune ligne routière n'est tracée (jamais une ligne droite) et les admins reçoivent une alerte.",
  // Fable round 7: the re-route row is "Re-routes per trip" (the old key stays for history).
  "Re-routes per trip": "Recalculs par course",
};
