/** French dictionary, area c92-pickup-circle: Pricing › Fees "Set pickup circle" (contract v0.18.222 contract.json#pickupLock; Fable 2 M11). Add new keys at the end of this file. Merged in ../fr.ts in this order. */
import type { enC92PickupCircle } from "../en/c92-pickup-circle.ts";

export const frC92PickupCircle: Record<keyof typeof enC92PickupCircle, string> = {
  "{0} Set pickup circle": "{0} Cercle de prise en charge",
  "Set pickup circle": "Cercle de prise en charge",
  "Price kept, no new lookup within this many metres: the rider moves the pickup pin inside the circle without a new price or address lookup. 0 = off.": "Prix conservé, aucune nouvelle recherche dans ce nombre de mètres : le passager déplace l'épingle de prise en charge dans le cercle sans nouveau prix ni nouvelle recherche d'adresse. 0 = désactivé.",
  "Follow country": "Suivre le pays",
  "This zone follows the country: {0} m.": "Cette zone suit le pays : {0} m.",
  "This zone will follow the country after you publish.": "Cette zone suivra le pays après la publication.",
  "Set pickup circle must be whole metres from 0 to 1000.": "Le cercle de prise en charge doit être en mètres entiers de 0 à 1000.",
};
