/** French dictionary, area c88-silent-while-online: Dispatch › "Set offline without position" card, the two silence settings (DriverAppConfig.offers.autoOffline.silentExcludeSeconds / silentPushSeconds; contract v0.18.220 contract.json#silentWhileOnline). Add new keys at the end of this file. Merged in ../fr.ts. */
import type { enC88SilentWhileOnline } from "../en/c88-silent-while-online.ts";

export const frC88SilentWhileOnline: Record<keyof typeof enC88SilentWhileOnline, string> = {
  "Leave out of offers after seconds without position": "Retirer des offres après des secondes sans position",
  "Default 35 seconds. A driver whose phone sends no position for this long gets no offers and is not shown to riders. He stays online and is back the moment a position arrives.": "Par défaut 35 secondes. Un chauffeur dont le téléphone n'envoie aucune position pendant ce temps ne reçoit plus d'offres et n'est plus montré aux passagers. Il reste en ligne et revient dès qu'une position arrive.",
  "Remind by push after seconds without position": "Rappel par notification après des secondes sans position",
  "Default 75 seconds. The driver gets one push, “You're still online — open Movera to keep getting rides”. Only once until his phone sends a position again. Must be later than leaving him out of offers.": "Par défaut 75 secondes. Le chauffeur reçoit une notification : « Vous êtes toujours en ligne — ouvrez Movera pour continuer à recevoir des courses ». Une seule fois jusqu'à ce que son téléphone envoie de nouveau une position. Doit être plus tard que le retrait des offres.",
  "Leave out of offers without position: must be 20 to 120 whole seconds.": "Retirer des offres sans position : doit être de 20 à 120 secondes entières.",
  "Remind by push without position: must be 40 to 300 whole seconds.": "Rappel par notification sans position : doit être de 40 à 300 secondes entières.",
  "Remind by push without position: must be later than leaving the driver out of offers.": "Rappel par notification sans position : doit être plus tard que le retrait des offres.",
  " · no position for under a minute": " · aucune position depuis moins d'une minute",
  // v0.18.303 (contract.json#silentOnRide): PROPOSED words, the owner decides them.
  "Tell staff and the rider when the phone is silent before pickup": "Prévenir l'équipe et le passager quand le téléphone est muet avant la prise en charge",
  "Default off. On a ride before pickup: after these minutes without position the ride is marked “Car lost” for staff and the rider gets one push, and one more when the contact is back. Nothing is cancelled and no other driver is sent.": "Désactivé par défaut. Pendant une course, avant la prise en charge : après ce nombre de minutes sans position, la course est marquée « Voiture perdue » pour l'équipe et le passager reçoit une notification, puis une autre quand le contact revient. Rien n'est annulé et aucun autre chauffeur n'est envoyé.",
  "Minutes without position before pickup": "Minutes sans position avant la prise en charge",
  "Tell staff and the rider when the phone is silent before pickup: must be 2 to 15 whole minutes.": "Prévenir l'équipe et le passager quand le téléphone est muet avant la prise en charge : doit être de 2 à 15 minutes entières.",
};
