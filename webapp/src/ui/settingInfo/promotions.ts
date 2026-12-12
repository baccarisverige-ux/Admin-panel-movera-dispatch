import type { SettingInfoText } from "../SettingInfo.ts";

/** English "i" text, Settings › "Promotions on in this country" (riders/promotionForm/PromotionsEnabledSetting.tsx, shown by config/PromotionsCountryPanel.tsx). */
const t = (what: string, where: string, range: string, deflt: string, example: string, extremes: string): SettingInfoText => ({ what, where, range, default: deflt, example, extremes });

export const PROMOTIONS_INFO: Readonly<Record<string, SettingInfoText>> = {
  "riders.promotions.enabled": t(
    "Turns rider promotions and codes on or off for the whole country. Off: no rider sees a promotion card, gets a discount or can use a code.",
    "Riders in the country chosen in the top bar (its settings document, promotions.enabled). Switch country at the top to see another country's value.",
    "On or Off. On needs Movera discount credit on in the same country first.",
    "Off in every country, until the accountant answers about VAT and the taximeter there.",
    "France on, Sweden off: riders in Paris can use WINTER20, riders in Stockholm cannot.",
    "Off: prices are exactly as today. On: running promotions apply; Movera pays the discount and drivers earn the full price.",
  ),
};
