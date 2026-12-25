import { zoneSwitch } from "./zoneSwitch.ts";

/**
 * How a zone's drivers give their bank (contract v0.18.281, contract.json#driverBankDetails.mode / .modeSwitch):
 * DriverAppConfig.bankDetails { mode: stripe | typed }, missing = stripe. "On" here = typed. The same rule and the same
 * paths as the bank payouts switch (live/zoneSwitch.ts).
 */
export const BANK_DETAILS_SINCE = "0.18.281";
export const bankDetailsMode = zoneSwitch({ key: "bankDetails", field: "mode", on: "typed", off: "stripe", since: BANK_DETAILS_SINCE, publishOnly: "bank_details_publish_only" });
export const bankDetailsModeChangeWaits = bankDetailsMode.changeWaits;
