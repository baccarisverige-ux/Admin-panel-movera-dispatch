/** Swedish dictionary, area c109-server-settings: settings the page reads from the server. PROPOSED words. Merged in ../sv.ts in this order. */
import type { enC109ServerSettings } from "../en/c109-server-settings.ts";

export const svC109ServerSettings: Record<keyof typeof enC109ServerSettings, string> = {
  "Could not be read from the server. Nothing here is sent until it can be read. Reload the page.": "Kunde inte läsas från servern. Inget här skickas förrän det kan läsas. Ladda om sidan.",
  "{0}: other app settings are saved but not published. Publish them first, then publish this again.": "{0}: andra appinställningar är sparade men inte publicerade. Publicera dem först och publicera sedan det här igen.",
  "Not saved: {0}.": "Inte sparat: {0}.",
};
