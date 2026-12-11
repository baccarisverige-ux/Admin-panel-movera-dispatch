/** French dictionary, area c86-stale-fix: Pricing › Tips & limits › "Parked cars with an old position" (CountryRules.staleFixMaxMinutes) and the live maps' "Old position · measured X min ago" (contract v0.18.218 contract.json#staleFix; owner "A: stay visible", default 20 min). Add new keys at the end of this file. Merged in ../fr.ts. */
import type { enC86StaleFix } from "../en/c86-stale-fix.ts";

export const frC86StaleFix: Record<keyof typeof enC86StaleFix, string> = {
  "{0} Parked cars with an old position": "{0} Voitures garées avec une ancienne position",
  "A driver app in the background on a phone that stands still sends its last position again. For this many minutes such a parked car stays on the rider's map and gets offers, with the distance from that last point. A car that was moving, or a phone that stops sending, keeps the 5-minute rule. The live map shows “Old position · measured X min ago”.": "Une application chauffeur en arrière-plan sur un téléphone immobile renvoie sa dernière position. Pendant ce nombre de minutes, une telle voiture garée reste sur la carte du passager et reçoit des offres, avec la distance depuis ce dernier point. Une voiture qui roulait, ou un téléphone qui n'envoie plus rien, garde la règle des 5 minutes. La carte en direct affiche « Ancienne position · mesurée il y a X min ».",
  "Old position of a parked car counts for": "L'ancienne position d'une voiture garée compte pendant",
  "{0} Old position of a parked car: must be a whole number of minutes from {1} to {2}.": "{0} Ancienne position d'une voiture garée : doit être un nombre entier de minutes de {1} à {2}.",
  "Old position of a parked car counts for: {0} min → {1} min": "L'ancienne position d'une voiture garée compte pendant : {0} min → {1} min",
  "Old position · measured {0} min ago": "Ancienne position · mesurée il y a {0} min",
};
