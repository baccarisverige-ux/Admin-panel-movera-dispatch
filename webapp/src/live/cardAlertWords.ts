import type { MessageKey } from "../i18n/index.ts";
import { tr } from "../i18n/index.ts";

/**
 * Card alerts in the admin's language (words: Fable 3, 2026-12-22). An alert is known by the start of its key
 * (card_alerts.alert_key), up to the first ":", never by the server's sentence. A key that is not here keeps the server's
 * title, so a new alert is never hidden. transfer_refused has its own words (transferRefused.ts).
 * One key for two cases (company_payout_stop: waits / left and paused; hold_outside: captured / cancelled): the words are
 * true for both until the server sends a code.
 */
export const CARD_ALERT_WORDS = {
  "company_payout_stop": "A fleet driver's payout is waiting",
  "card_debt_stuck": "A card debt charge has had no answer for over a day: check it in Stripe",
  "refund_outside": "A card refund was made outside Movera",
  "card_job_stuck": "A card payment step keeps failing",
  "hold_outside": "A card hold was changed outside Movera",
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
} as const satisfies Record<string, MessageKey>;

export function cardAlertWords(alertKey: string): string | null {
  const end = alertKey.indexOf(":");
  const kind = end < 0 ? alertKey : alertKey.slice(0, end);
  // Every key says what it is about after the ":", but this one.
  if ((end < 0) !== (kind === "connect_webhook_secret_missing")) return null;
  return Object.hasOwn(CARD_ALERT_WORDS, kind) ? tr(CARD_ALERT_WORDS[kind as keyof typeof CARD_ALERT_WORDS]) : null;
}
