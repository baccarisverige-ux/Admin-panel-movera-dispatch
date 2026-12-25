/** French dictionary, area c109-server-settings: settings the page reads from the server. PROPOSED words. Merged in ../fr.ts in this order. */
import type { enC109ServerSettings } from "../en/c109-server-settings.ts";

export const frC109ServerSettings: Record<keyof typeof enC109ServerSettings, string> = {
  "Could not be read from the server. Nothing here is sent until it can be read. Reload the page.": "Lecture impossible depuis le serveur. Rien n'est envoyé tant que la lecture échoue. Rechargez la page.",
  "{0}: other app settings are saved but not published. Publish them first, then publish this again.": "{0} : d'autres réglages de l'application sont enregistrés mais pas publiés. Publiez-les d'abord, puis publiez ceci à nouveau.",
  "Not saved: {0}.": "Non enregistré : {0}.",
};
