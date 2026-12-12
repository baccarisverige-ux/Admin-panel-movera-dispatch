/** Swedish dictionary, area c86-stale-fix: Pricing › Tips & limits › "Parked cars with an old position" (CountryRules.staleFixMaxMinutes) and the live maps' "Old position · measured X min ago" (contract v0.18.218 contract.json#staleFix; owner "A: stay visible", default 20 min). Add new keys at the end of this file. Merged in ../sv.ts. */
import type { enC86StaleFix } from "../en/c86-stale-fix.ts";

export const svC86StaleFix: Record<keyof typeof enC86StaleFix, string> = {
  "{0} Parked cars with an old position": "{0} Parkerade bilar med gammal position",
  "A driver app in the background on a phone that stands still sends its last position again. For this many minutes such a parked car stays on the rider's map and gets offers, with the distance from that last point. A car that was moving, or a phone that stops sending, keeps the 5-minute rule. The live map shows “Old position · measured X min ago”.": "En förarapp i bakgrunden på en telefon som står still skickar sin senaste position igen. Så här många minuter stannar en sådan parkerad bil kvar på resenärens karta och får erbjudanden, med avståndet från den senaste punkten. En bil som rörde sig, eller en telefon som slutar skicka, behåller 5-minutersregeln. Livekartan visar ”Gammal position · mätt för X min sedan”.",
  "Old position of a parked car counts for": "Gammal position för en parkerad bil gäller i",
  "{0} Old position of a parked car: must be a whole number of minutes from {1} to {2}.": "{0} Gammal position för en parkerad bil: måste vara ett helt antal minuter från {1} till {2}.",
  "Old position of a parked car counts for: {0} min → {1} min": "Gammal position för en parkerad bil gäller i: {0} min → {1} min",
  "Old position · measured {0} min ago": "Gammal position · mätt för {0} min sedan",
};
