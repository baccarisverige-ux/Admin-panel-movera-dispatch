/** Swedish dictionary, area c84-live-pickup-eta: Dispatch › Rides "Live pickup time" (contract v0.18.203 contract.json#livePickupEta; Fable live ETA step 3). Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC84LivePickupEta } from "../en/c84-live-pickup-eta.ts";

export const svC84LivePickupEta: Record<keyof typeof enC84LivePickupEta, string> = {
  "Live pickup time": "Live-hämtningstid",
  "Shows riders a live pickup time on Choose your ride, updated every few seconds from where free cars are right now. It uses distance and a fixed speed, like the price quote, not live traffic.": "Visar resenärer en live-hämtningstid på Välj resa, uppdaterad med några sekunders mellanrum utifrån var lediga bilar är just nu. Den använder avstånd och en fast hastighet, som prisförslaget, inte trafik i realtid.",
  "Ask again every": "Fråga igen var",
  "Stop the pulse after": "Sluta pulsera efter",
  "Newest car position at most": "Bilens senaste position högst",
  "ask again every": "fråga igen var",
  "stop the pulse after": "sluta pulsera efter",
  "newest car position at most": "bilens senaste position högst",
  "Live pickup time: {0} must be a whole number from {1} to {2} seconds.": "Live-hämtningstid: {0} måste vara ett heltal från {1} till {2} sekunder.",
  "Live pickup time: stop the pulse after must be greater than ask again every, or the server would use the defaults.": "Live-hämtningstid: sluta pulsera efter måste vara större än fråga igen var, annars använder servern standardvärdena.",
  "The pulse may flicker: keep stop the pulse after at least {0} s (ask again every + {1} s server cache).": "Pulsen kan flimra: håll sluta pulsera efter minst {0} s (fråga igen var + {1} s servercache).",
  "Live pickup time — {0}: {1}": "Live-hämtningstid — {0}: {1}",
  "Live pickup time: ask again every (s)": "Live-hämtningstid: fråga igen var (s)",
  "Live pickup time: stop the pulse after (s)": "Live-hämtningstid: sluta pulsera efter (s)",
  "Live pickup time: newest car position at most (s)": "Live-hämtningstid: bilens senaste position högst (s)",
};
