/** French dictionary, area c87-old-position-offers: Dispatch › Exclusive › "Time to accept with an old position" (DispatchDocument.exclusive.oldPositionSeconds; contract v0.18.219 contract.json#oldPositionOffers, owner chose both A and B). Add new keys at the end of this file. Merged in ../fr.ts. */
import type { enC87OldPositionOffers } from "../en/c87-old-position-offers.ts";

export const frC87OldPositionOffers: Record<keyof typeof enC87OldPositionOffers, string> = {
  "Time to accept with an old position": "Délai d'acceptation avec une ancienne position",
  "A parked driver whose phone only re-sends its last position may be asleep: the offer runs out sooner and goes to the next driver. Never longer than the time to accept.": "Un chauffeur garé dont le téléphone ne fait que renvoyer sa dernière position dort peut-être : l'offre expire plus tôt et passe au chauffeur suivant. Jamais plus long que le délai d'acceptation.",
  "Exclusive time with an old position": "Délai exclusif avec une ancienne position",
  "Exclusive time to accept with an old position": "Délai d'acceptation exclusif avec une ancienne position",
  "Exclusive: time to accept with an old position must be 5 to 30 whole seconds.": "Exclusif : le délai d'acceptation avec une ancienne position doit être de 5 à 30 secondes entières.",
};
