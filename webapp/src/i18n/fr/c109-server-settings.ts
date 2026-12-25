/** French dictionary, area c109-server-settings: settings the page reads from the server. PROPOSED words. Merged in ../fr.ts in this order. */
import type { enC109ServerSettings } from "../en/c109-server-settings.ts";

export const frC109ServerSettings: Record<keyof typeof enC109ServerSettings, string> = {
  "Could not be read from the server. Nothing here is sent until it can be read. Reload the page.": "Lecture impossible depuis le serveur. Rien n'est envoyé tant que la lecture échoue. Rechargez la page.",
  "{0}: other app settings are saved but not published. Publish them first, then publish this again.": "{0} : d'autres réglages de l'application sont enregistrés mais pas publiés. Publiez-les d'abord, puis publiez ceci à nouveau.",
  "Not saved: {0}.": "Non enregistré : {0}.",
  "This cannot be saved on the server yet: {0}. Put it back, then publish the rest.": "Ceci ne peut pas encore être enregistré sur le serveur : {0}. Remettez-le comme avant, puis publiez le reste.",
  "Rules for all of {0}": "Règles pour tout le pays : {0}",
  "All of {0}: its Standard and every zone with settings of its own.": "Tout le pays ({0}) : son Standard et chaque zone qui a ses propres réglages.",
};
