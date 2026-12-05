/** French dictionary, area c84-live-pickup-eta: Dispatch › Rides "Live pickup time" (contract v0.18.204 contract.json#livePickupEta; Fable live ETA step 3). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC84LivePickupEta } from "../en/c84-live-pickup-eta.ts";

export const frC84LivePickupEta: Record<keyof typeof enC84LivePickupEta, string> = {
  "Live pickup time": "Heure de prise en charge en direct",
  "Shows riders a live pickup time on Choose your ride, updated every few seconds from where free cars are right now. It uses distance and a fixed speed, like the price quote, not live traffic.": "Affiche aux passagers une heure de prise en charge en direct sur Choisir un trajet, mise à jour toutes les quelques secondes selon la position actuelle des voitures libres. Elle utilise la distance et une vitesse fixe, comme le devis, pas le trafic en temps réel.",
  "Ask again every": "Redemander toutes les",
  "Stop the pulse after": "Arrêter la pulsation après",
  "Newest car position at most": "Position de la voiture au plus",
  "ask again every": "redemander toutes les",
  "stop the pulse after": "arrêter la pulsation après",
  "newest car position at most": "position de la voiture au plus",
  "Live pickup time: {0} must be a whole number from {1} to {2} seconds.": "Heure de prise en charge en direct : {0} doit être un nombre entier de {1} à {2} secondes.",
  "Live pickup time: stop the pulse after must be greater than ask again every, or the server would use the defaults.": "Heure de prise en charge en direct : arrêter la pulsation après doit être supérieur à redemander toutes les, sinon le serveur utilise les valeurs par défaut.",
  "The pulse may flicker: keep stop the pulse after at least {0} s (ask again every + {1} s server cache).": "La pulsation peut clignoter : gardez arrêter la pulsation après à au moins {0} s (redemander toutes les + {1} s de cache serveur).",
  "Live pickup time — {0}: {1}": "Heure de prise en charge en direct — {0} : {1}",
  "Live pickup time: ask again every (s)": "Heure de prise en charge en direct : redemander toutes les (s)",
  "Live pickup time: stop the pulse after (s)": "Heure de prise en charge en direct : arrêter la pulsation après (s)",
  "Live pickup time: newest car position at most (s)": "Heure de prise en charge en direct : position de la voiture au plus (s)",
};
