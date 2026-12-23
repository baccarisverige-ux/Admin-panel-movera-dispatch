import type { MessageKey } from "../i18n/index.ts";
import { tr } from "../i18n/index.ts";

/**
 * Card alerts in the admin's language (words: Fable 3, 2026-12-22). An alert is known by the start of its key
 * (card_alerts.alert_key), up to a ":", never by the server's sentence. A key that is not here keeps the server's
 * title, so a new alert is never hidden. A refused payout or held share names
 * its payout and trip (transferRefused.ts).
 * One key for two cases (company_payout_stop: waits / left and paused; hold_outside: captured / cancelled;
 * payout_restore: failed / stays manual): the words are
 * true for both until the server sends a code.
 */
export const CARD_ALERT_WORDS = {
  "company_payout_stop": "A fleet driver's payout is waiting",
  "card_debt_stuck": "A card debt charge has had no answer for over a day: check it in Stripe",
  "refund_outside": "A card refund was made outside Movera",
  "card_job_stuck": "A card payment step keeps failing",
  "hold_outside": "A card hold was changed outside Movera",
  // ANSWERS.md 2026-12-23 03:03: a card hold taken outside Movera (server H adds the amount to the alert).
  "hold_taken_outside": "A held card amount was taken outside Movera",
  "payout_failed": "A driver's bank payout failed",
  "dispute": "Card dispute (chargeback) on a ride",
  "refund_failed": "A card refund failed",
  "refund_refused": "Stripe refused a card refund",
  "transfer.failed": "A card payout to a driver failed",
  "transfer.reversed": "A card payout to a driver was reversed",
  "transfer_unrecorded": "A card payout was sent for a payout that is no longer pending",
  "low_balance": "The Stripe balance is below the planned driver payouts",
  "renewal_refused": "A card hold could not be renewed",
  "stripe_auth_refused": "Stripe refused this server's key: card payments fail until it is fixed",
  "connect_webhook_secret_missing": "Card payments are on, but driver account and payout news from Stripe is not received",
  "approved_fee_refund_not_sent": "An approved fee refund was not sent",
  "payout_schedule:payout_pause": "A driver's Stripe payouts could not be held after a bank change",
  "payout_schedule:payout_restore": "A driver's Stripe payout schedule was not set back after a bank change: check it in Stripe",
  "transfer_refused:payout_pause": "Stripe refused to hold a driver's payouts after a bank change",
  "transfer_refused:payout_restore": "Stripe refused to set a driver's payout schedule back after a bank change",
  "erased_disputed": "A disputed card debt of an erased account waits for an admin",
  // Server F22 4A (f3b052fb): a ride whose card is still held an hour after its end (words: ANSWERS-F 18:57).
  "card_held_late": "A ride's card payment is not finished",
  // Server F22 5D: at the seven-day edge, a ride whose card part was never charged (words: ANSWERS-F 19:52).
  "card_part_never_charged": "The card part of a ride was never charged",
  // L-ADMIN-LANGUAGE (leading 2026-12-23 03:35): server cardDebtSmall.ts and cardRefundOutcome.ts.
  "small_card_parts": "A rider often leaves a card part too small to charge",
  "refund_paid_twice": "A refund was paid twice: the card took it after all",
} as const satisfies Record<string, MessageKey>;

export function cardAlertWords(alertKey: string): string | null {
  for (const [start, words] of Object.entries(CARD_ALERT_WORDS)) {
    // Every key says what it is about after its start and a ":", but this one, which is whole.
    if (start === "connect_webhook_secret_missing" ? alertKey === start : alertKey.startsWith(`${start}:`)) return tr(words);
  }
  return null;
}
