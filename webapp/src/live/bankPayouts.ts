import { switchEditable, switchRequest, switchWaiting, zoneSwitch, type SwitchAnswer, type SwitchChange, type SwitchRead } from "./zoneSwitch.ts";

/**
 * The switch for bank payouts per zone (contract v0.18.271, v0.18.272 and v0.18.300, contract.json#bankPayouts):
 * DriverAppConfig.bankPayouts { on }, missing = off. How it is read and changed: live/zoneSwitch.ts.
 */

/** The first contract version whose server keeps the switch on every save and asks the code once, at the publish. */
export const BANK_PAYOUTS_SINCE = "0.18.300";
const bankPayouts = zoneSwitch({ key: "bankPayouts", field: "on", on: true, off: false, since: BANK_PAYOUTS_SINCE, publishOnly: "bank_payouts_publish_only", zoneOnly: "bank_payouts_zone_only" });

export type BankPayoutsRead = SwitchRead;
export type BankPayoutsChange = SwitchChange;
export type BankPayoutsAnswer = SwitchAnswer;
export const bankPayoutsOf = bankPayouts.of;
export const bankPayoutsChangeWaits = bankPayouts.changeWaits;
export const loadBankPayouts = bankPayouts.load;
export const publishBankPayouts = bankPayouts.publish;
export const undoBankPayouts = bankPayouts.undo;
export const bankPayoutsRefusal = bankPayouts.refusal;
export const bankPayoutsEditable = switchEditable;
export const bankPayoutsWaiting = switchWaiting;
export const bankPayoutsRequest = switchRequest;
