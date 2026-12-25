/** French dictionary, area c51-live-location: contract v0.18.144 (contract.json#liveLocation): Dispatch › Safety switch "Live location" (default off) and the adjust-pickup banner distance. Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC51LiveLocation } from "../en/c51-live-location.ts";

export const frC51LiveLocation: Record<keyof typeof enC51LiveLocation, string> = {
  "Live location": "Position en direct",
  "From accept until pickup each side's phone sends its place to the other, also with the phone locked. The driver's Share my location is on by itself; the rider is asked once and after a yes it is on by itself on every ride. Each can switch it off for a ride. These positions are passed on live and never saved. The zone switch is off by default until the load test passes.": "De l'acceptation à la prise en charge, le téléphone de chacun envoie sa position à l'autre, même téléphone verrouillé. Côté chauffeur, l'option Partager ma position s'active d'elle-même ; le passager est interrogé une seule fois et, après un oui, elle s'active d'elle-même à chaque course. Chacun peut la désactiver pour une course. Ces positions sont transmises en direct et jamais enregistrées. Le réglage de la zone est désactivé par défaut jusqu'à la réussite du test de charge.",
  "Riders and drivers can share their live location": "Les passagers et les chauffeurs peuvent partager leur position en direct",
  "Off: the apps hide Share my location in this zone. Usual value: off until the load test passes.": "Désactivé : les applis masquent Partager ma position dans cette zone. Valeur habituelle : désactivé jusqu'à la réussite du test de charge.",
  "Adjust-pickup banner from": "Bandeau d'ajustement de la prise en charge à partir de",
  "0 = off, or 10 to 500 m. The rider app offers to move the pickup to the rider's GPS when the rider is farther than this from the pickup.": "0 = désactivé, ou 10 à 500 m. L'appli passager propose de déplacer la prise en charge à la position GPS du passager quand il est plus loin que cela.",
  "Live location could not be read from the server for this zone. Reload the page and try again.": "La position en direct n'a pas pu être lue depuis le serveur pour cette zone. Rechargez la page et réessayez.",
};
