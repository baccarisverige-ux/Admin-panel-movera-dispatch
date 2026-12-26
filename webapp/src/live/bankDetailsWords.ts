import type { MessageKey } from "../i18n/index.ts";
import { BANK_PAYOUTS_WORDS, type BankPayoutsWord } from "./bankPayoutsWords.ts";

/**
 * The words of the bank a driver types (contract.json#driverBankDetails), as dictionary keys (sv and fr in i18n/sv and
 * i18n/fr, area c110-bank-details). PROPOSED: words shown to the owner before release (ownerOpen.q10).
 */

/** The zone's choice between Stripe and typed: the bank payouts switch's card with its own words. */
export const BANK_MODE_WORDS = {
  ...BANK_PAYOUTS_WORDS,
  title: "How drivers add their bank",
  help: "Stripe: drivers add their bank with Stripe. Typed in the app: drivers type their bank in the app, and their payouts are paid by hand.",
  on: "Typed in the app",
  off: "Stripe",
  unread: "How drivers add their bank could not be read from the server. Nothing can be changed here now. Reload the page.",
  noServer: "This server does not have this choice yet.",
  standard: "Drivers add their bank with Stripe: this zone uses the country's Standard. Give the zone its own settings first.",
  changeWaits: "A change of How drivers add their bank is saved but not live. Until a Super admin publishes or undoes it here, the driver settings of this zone cannot be published.",
  changeWaitsElsewhere: "A change of How drivers add their bank waits in this zone. A Super admin must publish it or undo it first, under Rides & stops.",
  turnOn: "Let drivers type their bank",
  turnOff: "Use Stripe",
  askOn: "Let drivers type their bank in {0}?",
  askOff: "Use Stripe in {0}?",
  whatOn: "Drivers in this zone type their bank in the app. Stripe sends them nothing, also while Bank payouts to drivers is on. Waiting payouts are paid by hand.",
  whatOff: "Drivers in this zone add their bank with Stripe. Waiting payouts are sent only while Bank payouts to drivers is on.",
  who: "All drivers in this zone.",
  when: "At once.",
  undo: "Use the same switch again. A bank that a driver typed stays saved.",
  publishOnly: "How drivers add their bank is changed only here, not by going back to an older version or to the Standard.",
} as const satisfies Readonly<Record<BankPayoutsWord, MessageKey>>;

/** The box on the driver page. */
export const BANK_DETAILS_WORDS = {
  title: "Bank typed by the driver",
  none: "No bank is saved.",
  changed: "Saved {0}",
  hold: "Payouts are paused until {0}.",
  manualHold: "An admin has paused this driver's payouts.",
  nameDiffers: "The account holder's name is not the name in Movera.",
  history: "Earlier banks",
  noticeSms: "SMS",
  noticeSmsOld: "SMS to the old number",
  noticeEmailOld: "E-mail to the old address",
  show: "Show the full number",
  ask: "Show the full bank number?",
  what: "The full number is shown once, on this page, for 60 seconds.",
  who: "This driver. Your name and your reason are saved in the Audit log.",
  undo: "Nothing is changed, so there is nothing to undo.",
  money: "No money moves.",
  holder: "Account holder",
  clearing: "Clearing number",
  account: "Account number",
  hide: "Hide",
  reason: BANK_PAYOUTS_WORDS.reason,
  code: BANK_PAYOUTS_WORDS.code,
  reasonNeeded: BANK_PAYOUTS_WORDS.reasonNeeded,
  codeNeeded: BANK_PAYOUTS_WORDS.codeNeeded,
  wrongCode: BANK_PAYOUTS_WORDS.wrongCode,
  notEnrolled: BANK_PAYOUTS_WORDS.notEnrolled,
  locked: BANK_PAYOUTS_WORDS.locked,
  superOnly: "Only a Super admin can see the full number.",
  revealLimit: "You have shown 10 full numbers in the last hour. Try again later.",
  storageOff: "The bank details cannot be read on the server now.",
} as const satisfies Readonly<Record<string, MessageKey>>;
export type BankDetailsWord = keyof typeof BANK_DETAILS_WORDS;
