/** Swedish dictionary, area c88-silent-while-online: Dispatch › "Set offline without position" card, the two silence settings (DriverAppConfig.offers.autoOffline.silentExcludeSeconds / silentPushSeconds; contract v0.18.220 contract.json#silentWhileOnline). Add new keys at the end of this file. Merged in ../sv.ts. */
import type { enC88SilentWhileOnline } from "../en/c88-silent-while-online.ts";

export const svC88SilentWhileOnline: Record<keyof typeof enC88SilentWhileOnline, string> = {
  "Leave out of offers after seconds without position": "Ta ur erbjudanden efter sekunder utan position",
  "Default 35 seconds. A driver whose phone sends no position for this long gets no offers and is not shown to riders. He stays online and is back the moment a position arrives.": "Standard 35 sekunder. En förare vars telefon inte skickar någon position så här länge får inga erbjudanden och visas inte för resenärer. Föraren är kvar online och är med igen så fort en position kommer.",
  "Remind by push after seconds without position": "Påminn med push efter sekunder utan position",
  "Default 75 seconds. The driver gets one push, “You're still online — open Movera to keep getting rides”. Only once until his phone sends a position again. Must be later than leaving him out of offers.": "Standard 75 sekunder. Föraren får en push: ”Du är fortfarande online – öppna Movera för att fortsätta få resor”. Bara en gång tills telefonen skickar en position igen. Måste vara senare än när föraren tas ur erbjudanden.",
  "Leave out of offers without position: must be 20 to 120 whole seconds.": "Ta ur erbjudanden utan position: måste vara 20 till 120 hela sekunder.",
  "Remind by push without position: must be 40 to 300 whole seconds.": "Påminn med push utan position: måste vara 40 till 300 hela sekunder.",
  "Remind by push without position: must be later than leaving the driver out of offers.": "Påminn med push utan position: måste vara senare än när föraren tas ur erbjudanden.",
  " · no position for under a minute": " · ingen position på under en minut",
};
