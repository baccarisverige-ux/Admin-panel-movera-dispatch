import type { MessageKey } from "../i18n/index.ts";

/**
 * The words of the bank payouts switch, as dictionary keys (sv and fr in i18n/sv and i18n/fr, area c107-bank-payouts).
 * PROPOSED: words shown to the owner before release (contract.json#bankPayouts.noWords: their own contract version).
 */
export const BANK_PAYOUTS_WORDS = {
  title: "Bank payouts to drivers",
  help: "On: at the next run, waiting payouts to drivers in this zone are sent to their bank, also those that waited while it was off. Off: no new payouts are sent. They wait, and nothing is lost.",
  on: "On",
  off: "Off",
  unread: "The bank payouts value could not be read from the server. Nothing can be changed here now. Reload the page.",
  noServer: "This server does not have the bank payouts switch yet.",
  standard: "Bank payouts are off: this zone uses the country's Standard. Give the zone its own settings first.",
  perZone: "Bank payouts to drivers are switched on or off in each zone, not here. Open the zone.",
  draftWaiting: "Other saved changes in this zone wait to be published. Publish them first.",
  changeWaits: "A change of Bank payouts to drivers is saved but not live. Until a Super admin publishes or undoes it here, the driver settings of this zone cannot be published.",
  changeWaitsElsewhere: "A change of Bank payouts to drivers waits in this zone. A Super admin must publish it or undo it first, under Rides & stops.",
  othersWait: "Other saved changes wait too. Undo this change, publish the others, then use the switch again.",
  publishWaiting: "Publish this change",
  undoWaiting: "Undo this change",
  superOnly: "Only a Super admin can change this.",
  turnOn: "Turn on bank payouts",
  turnOff: "Turn off bank payouts",
  askOn: "Turn on bank payouts in {0}?",
  askOff: "Turn off bank payouts in {0}?",
  whatOn: "Every waiting payout in this zone is sent at the next run. Money that is sent cannot be stopped here.",
  whatOff: "New payouts in this zone wait. Payouts already sent are not stopped.",
  where: "Only {0}. No other zone changes.",
  who: "Drivers in this zone who have added their bank.",
  when: "From the next payout run.",
  undo: "Use the same switch again. Money already sent does not come back.",
  reason: "Reason",
  code: "Your 6-digit code or a recovery code",
  reasonNeeded: "Write a reason of 3 to 300 characters.",
  codeNeeded: "Enter the 6-digit code from your authenticator app, or a recovery code.",
  wrongCode: "That code is not right. Wait for a new code and try again.",
  notEnrolled: "Set up two-step sign-in for your own account first.",
  locked: "Too many wrong codes. Wait 15 minutes and try again.",
  publishOnly: "Bank payouts are changed only with their own switch, not by going back to an older version or to the Standard.",
  notSaved: "Nothing was changed.",
} as const satisfies Readonly<Record<string, MessageKey>>;
export type BankPayoutsWord = keyof typeof BANK_PAYOUTS_WORDS;
