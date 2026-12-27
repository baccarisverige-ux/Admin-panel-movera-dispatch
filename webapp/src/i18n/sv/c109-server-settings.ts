/** Swedish dictionary, area c109-server-settings: settings the page reads from the server. PROPOSED words. Merged in ../sv.ts in this order. */
import type { enC109ServerSettings } from "../en/c109-server-settings.ts";

export const svC109ServerSettings: Record<keyof typeof enC109ServerSettings, string> = {
  "Could not be read from the server. Nothing here is sent until it can be read. Reload the page.": "Kunde inte läsas från servern. Inget här skickas förrän det kan läsas. Ladda om sidan.",
  "{0}: other app settings are saved but not published. Publish them first, then publish this again.": "{0}: andra appinställningar är sparade men inte publicerade. Publicera dem först och publicera sedan det här igen.",
  "Not saved: {0}.": "Inte sparat: {0}.",
  "This cannot be saved on the server yet: {0}. Put it back, then publish the rest.": "Det här kan inte sparas på servern ännu: {0}. Ändra tillbaka det och publicera sedan resten.",
  "Rules for all of {0}": "Regler för hela {0}",
  "All of {0}: its Standard and every zone with settings of its own.": "Hela {0}: landets Standard och varje zon med egna inställningar.",
};
