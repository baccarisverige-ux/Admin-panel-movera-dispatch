import type { SettingInfoPart, SettingInfoTexts } from "./SettingInfo.ts";
import { PRICING_INFO } from "./settingInfo/pricing.ts";
import { TIPS_INFO } from "./settingInfo/tips.ts";
import { SETTINGS_INFO } from "./settingInfo/settings.ts";
import { DISPATCH_ZONE_INFO } from "./settingInfo/dispatchZone.ts";
import { DISPATCH_OFFERS_INFO } from "./settingInfo/dispatchOffers.ts";
import { MORE_INFO, MORE_INFO_2 } from "./settingInfo/more.ts";
import { PROMOTIONS_INFO } from "./settingInfo/promotions.ts";
import { PAY_IN_APP_INFO } from "./settingInfo/payInApp.ts";
// v0.18.226 P1b: Settings › Invoices.
import { IDENTITY_INFO } from "./settingInfo/identity.ts";
import { INVOICE_INFO } from "./settingInfo/invoices.ts";

/**
 * English texts of the small "i" next to each admin setting (owner 2026-11-16 "Make it only english"): what it is for,
 * where it applies, unit / range / default, an example. Loaded on the first open of an "i" (its own file in the build).
 */
export const SETTING_INFO: SettingInfoTexts = {
  ...PRICING_INFO,
  ...TIPS_INFO,
  ...SETTINGS_INFO,
  ...DISPATCH_ZONE_INFO,
  ...DISPATCH_OFFERS_INFO,
  ...MORE_INFO,
  ...MORE_INFO_2,
  ...PROMOTIONS_INFO,
  ...PAY_IN_APP_INFO,
  // v0.18.226 P1b
  ...INVOICE_INFO,
  ...IDENTITY_INFO,
};

/** The six parts of every card, in order (in this lazy file so the first page load does not carry the titles). */
export const SETTING_INFO_PARTS: readonly SettingInfoPart[] = [
  { key: "what", title: "What it does" }, // i18n-ignore: owner 2026-11-16 "Make it only english"
  { key: "where", title: "Who and where it affects" }, // i18n-ignore: owner 2026-11-16 "Make it only english"
  { key: "range", title: "Unit and allowed range" }, // i18n-ignore: owner 2026-11-16 "Make it only english"
  { key: "default", title: "Default" }, // i18n-ignore: owner 2026-11-16 "Make it only english"
  { key: "example", title: "Example" }, // i18n-ignore: owner 2026-11-16 "Make it only english"
  { key: "extremes", title: "At the extremes" }, // i18n-ignore: owner 2026-11-16 "Make it only english"
];
