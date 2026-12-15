/** Swedish dictionary, area c92-pickup-circle: Pricing › Fees "Set pickup circle" (contract v0.18.222 contract.json#pickupLock; Fable 2 M11). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC92PickupCircle } from "../en/c92-pickup-circle.ts";

export const svC92PickupCircle: Record<keyof typeof enC92PickupCircle, string> = {
  "{0} Set pickup circle": "{0} Cirkel för upphämtning",
  "Set pickup circle": "Cirkel för upphämtning",
  "Price kept, no new lookup within this many metres: the rider moves the pickup pin inside the circle without a new price or address lookup. 0 = off.": "Priset behålls, ingen ny sökning inom så här många meter: resenären flyttar upphämtningsnålen inom cirkeln utan nytt pris eller ny adressökning. 0 = av.",
  "Follow country": "Följ landet",
  "This zone follows the country: {0} m.": "Den här zonen följer landet: {0} m.",
  "This zone will follow the country after you publish.": "Den här zonen följer landet efter publicering.",
  "Set pickup circle must be whole metres from 0 to 1000.": "Cirkeln för upphämtning måste vara hela meter från 0 till 1000.",
};
