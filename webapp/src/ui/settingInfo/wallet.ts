import type { SettingInfoText } from "../SettingInfo.ts";

/** English "i" texts (owner 2026-11-16 "Make it only english"), Riders › Rider wallet (live/LiveWalletSetting.tsx + live/riderWallet.ts; contract 0.18.214 draft). */
const t = (what: string, where: string, range: string, deflt: string, example: string, extremes: string): SettingInfoText => ({ what, where, range, default: deflt, example, extremes });

export const WALLET_INFO: Readonly<Record<string, SettingInfoText>> = {
  "money.wallet.enabled": t("The rider's Movera balance (refunds, money added by Movera, vouchers) is used first on a ride paid in the car; the rest is paid in the car. The wallet is not a way to pay and riders cannot top it up.",
    "Riders › Rider wallet, for the country picked at the top (its Standard country rules); rides that start after the change. Riders and drivers of that country on pay-in-car rides; admins with settings publish change it.",
    "ON or OFF.",
    "OFF in every country (today: the released rider app has the wallet off).",
    "ON in Sweden: a rider with 50 kr in the wallet takes a 180 kr ride paid in the car — 50 kr comes from the wallet and the rider pays 130 kr in the car; the driver earns as on 180 kr.",
    "OFF: balances are kept but never used, the rider pays the full price in the car; ON: every pay-in-car ride uses the balance first.",
  ),
};
