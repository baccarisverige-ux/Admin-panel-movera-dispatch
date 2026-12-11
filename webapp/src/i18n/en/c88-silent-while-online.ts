/** English dictionary, area c88-silent-while-online: Dispatch › "Set offline without position" card, the two silence settings (DriverAppConfig.offers.autoOffline.silentExcludeSeconds / silentPushSeconds; contract v0.18.220 contract.json#silentWhileOnline). Add new keys at the end of this file. Merged in ../en.ts. */
export const enC88SilentWhileOnline = {
  "Leave out of offers after seconds without position": "Leave out of offers after seconds without position",
  "Default 35 seconds. A driver whose phone sends no position for this long gets no offers and is not shown to riders. He stays online and is back the moment a position arrives.": "Default 35 seconds. A driver whose phone sends no position for this long gets no offers and is not shown to riders. He stays online and is back the moment a position arrives.",
  "Remind by push after seconds without position": "Remind by push after seconds without position",
  "Default 75 seconds. The driver gets one push, “You're still online — open Movera to keep getting rides”. Only once until his phone sends a position again. Must be later than leaving him out of offers.": "Default 75 seconds. The driver gets one push, “You're still online — open Movera to keep getting rides”. Only once until his phone sends a position again. Must be later than leaving him out of offers.",
  "Leave out of offers without position: must be 20 to 120 whole seconds.": "Leave out of offers without position: must be 20 to 120 whole seconds.",
  "Remind by push without position: must be 40 to 300 whole seconds.": "Remind by push without position: must be 40 to 300 whole seconds.",
  "Remind by push without position: must be later than leaving the driver out of offers.": "Remind by push without position: must be later than leaving the driver out of offers.",
  " · no position for under a minute": " · no position for under a minute",
} as const;
