import type { SettingInfoText } from "../SettingInfo.ts";

/** English "i" texts, Settings › Pay in the app (config/AppPaymentMethodsPanel.tsx; v0.18.229 P2 K3, contract.json#appPaymentMethods). */
const t = (what: string, where: string, range: string, deflt: string, example: string, extremes: string): SettingInfoText => ({ what, where, range, default: deflt, example, extremes });

export const PAY_IN_APP_INFO: Readonly<Record<string, SettingInfoText>> = {
  "settings.payInApp.switch": t(
    "Lets riders pay with Klarna, Revolut Pay or Link in the country chosen in the top bar. Each method has its own switch.",
    "Riders of the country chosen in the top bar (its Standard country rules, appPaymentMethods). Shown only in zones where card payments are on, and only to rider apps new enough to use it.",
    "On or Off. Locked while the payment company does not offer the method in the country (Revolut Pay: France only) or Movera's payment test of the method is not done.",
    "Off in every country. Every method is locked until a server release marks it ready.",
    "Klarna on in Sweden: a rider in Stockholm can choose Klarna and approves the payment in the Klarna app.",
    "Off: riders do not see the method. On: riders can choose it; the driver collects nothing in the car.",
  ),
  "settings.payInApp.approveWait": t(
    "How long a rider has to approve a higher price in the Klarna or Revolut app after a route change. Not approved in time: the rider's saved card pays. No saved card: the route is not changed.",
    "Riders paying with Klarna or Revolut Pay in the country chosen in the top bar (its Standard country rules, appPaymentMethods.approveWaitSeconds).",
    "Seconds, a whole number from 30 to 600 (10 minutes).",
    "120 seconds (2 minutes).",
    "90: the rider has 1 minute 30 seconds to approve the new price in Klarna.",
    "30: very little time, more rides move to the saved card. 600: the new route waits up to 10 minutes for the approval.",
  ),
};
