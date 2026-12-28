import type { ErrorCode } from "../api/httpClient.ts";
import type { MessageKey } from "../i18n/core.ts";

/**
 * L-ADMIN-ENGLISH-REFUSAL: what a refusal of the server says in the panel's own words, by its reason. Reasons with a
 * text elsewhere (live/format.ts errorText, the areas' own functions) are not repeated here.
 */
export const REFUSAL_WORDS = {
  adjust_after_accept: "Change the fare or the driver's pay after a driver has accepted.",
  admin_not_found: "This admin was not found.",
  admin_update_required: "This amount needs a second admin. Reload the page to send it for approval.",
  airport_not_found: "This airport was not found.",
  alert_in_incidents: "Take, pass and solve this alert in Incidents.",
  alert_not_found: "This alert was not found.",
  alert_taken: "Another admin works on this alert.",
  already_live: "That version is already live.",
  already_paid: "This payout is already paid.",
  approval_not_found: "This request was not found.",
  area_not_found: "This area was not found.",
  assignee_not_allowed: "Pick another admin.",
  // B10 (contract.json supportSettings.autoMessages.limits): the server's own sentence was English in every language.
  auto_message_invalid: "An automatic message is not valid: it needs a text of 1 to 1000 characters in Swedish, French and English, and minutes (1 to 10080) only where they are asked for.",
  bonus_not_found: "This campaign was not found.",
  bonus_over_limit: "That is more bonus than one trip may carry. Change the limit in Pricing.",
  card_payments_cash_only: "Card and Apple Pay cannot be turned on in this country (cash only).",
  // Server train n3 (F23): marking a failed card refund paid when the card got it after all.
  // "Still to trace" (Rules REPORT-H2): a failed card refund that is gone (server cardRefundOutcome.ts:183).
  card_refund_failure_not_found: "This refund was not found.",
  // v0.18.254 givenBack (server #487 cardRefundOutcome.ts settled()): given back, let choose or sent after all already.
  card_refund_failure_settled: "This refund is already settled.",
  card_refund_sent: "The card has this refund or is still getting it. Do not pay it now. Check again later.",
  category_archived: "This car type is already deleted.",
  category_exists: "A car type with this name already exists.",
  category_in_use: "This car type has booked trips. Delete it when they are done.",
  category_not_archived: "This car type is not deleted.",
  category_not_found: "This car type was not found.",
  chat_closed: "The chat is closed.",
  config_not_published: "No settings are published for this zone yet.",
  content_version_not_found: "This version was not found.",
  country_not_found: "There is no zone in this country.",
  country_rules_not_published: "Publish this country's rules first.",
  credit_note_not_found: "This credit note was not found.",
  details_missing: "The driver has not sent their details yet.",
  driver_not_found: "This driver was not found.",
  driver_pay_no_driver: "This trip has no driver.",
  empty_file: "The file is empty.",
  expires_in_past: "The end time must be in the future.",
  fee_not_found: "There is no fee to pay for this trip.",
  fee_not_owed: "There is no unpaid fee on this trip.",
  file_too_large: "The file is larger than 10 MB.",
  fleet_not_found: "This fleet was not found.",
  incident_closed: "The safety case is closed. Numbers and contacts are shown only while it is open.",
  invalid_amount: "The amount must be above 0.",
  invalid_file_content: "This file is not a photo or PDF.",
  no_contact: "There is no phone number for this person.",
  no_fee_to_waive: "There is no unpaid fee on this trip.",
  no_surge: "There is no surge to stop.",
  no_waiting: "The driver has not arrived yet.",
  not_paid: "Only a paid trip can be refunded.",
  nothing_to_approve: "No payout of this run waits for approval.",
  nothing_to_change: "There is nothing to change.",
  nothing_to_pay: "There is nothing to pay in this period: every trip is already in a payout.",
  pair_not_found: "This blocked pair was not found.",
  pause_days_required: "Say for how many days the rider is paused.",
  permission_missing: "Your role may not act on this kind of alert.",
  promotion_dates_invalid: "The new end is in the past. Use End instead.",
  raise_off: "Raising the driver's pay for a booked ride is switched off in this zone.",
  range_in_future: "A payout can only cover time that has passed.",
  recommended_below_min: "The recommended version must be at least the minimum version.",
  refund_not_found: "This refund was not found.",
  rider_not_found: "This rider was not found.",
  run_not_approved: "The run of this payout is not approved yet.",
  // Session A yes (06:14): the Taximeter line card's own words (server src/finance/taximeterSetting.ts:14; LiveTaximeterLine.tsx).
  taximeter_needs_credit: "Turn the Movera discount credit on first.",
  // Question 47 (yes, 2026-12-23): Rules REPORT-H2 table; no_card_refund and no_stripe_payment are money.
  country_unknown: "There are no invoices in this country.",
  fleet_account: "A fleet account cannot join another fleet.",
  fleet_not_approved: "The fleet is not approved yet.",
  fleet_owner: "The owner cannot leave their own fleet.",
  invite_push_off: "The Face ID push is off for this country.",
  make_not_found: "This car make was not found.",
  model_not_found: "This car model was not found.",
  no_card_refund: "There is no card refund of this amount left to change.",
  no_stripe_payment: "This fee was not paid by card, so there is no card payment to refund.",
  not_movera_ticket: "Only a Movera ticket can be closed without an answer.",
  queue_area_not_found: "This airport has no queue area yet.",
  // Server e36f27a2: a hand-made offer to a driver whose booked ride clashes (never the server's sentence with the name).
  reservation_clash: "The driver has a booked ride that clashes with this ride.",
  restore_expired: "It was deleted more than 30 days ago and can no longer be restored.",
  zone_not_found: "This zone was not found.",
  // Question 45 (yes, 2026-12-23): the support desk (server src/support/desk.ts:352-419, src/support/tickets.ts).
  ticket_claimed: "Another admin works on this ticket.",
  ticket_closed: "This ticket is closed.",
  ticket_not_open: "This ticket is not open.",
  ticket_not_solved: "This ticket is not solved.",
  // Every desk action, reply and Finish (tickets.ts:393); Leave has its own words (supportDesk.ts deskRefusal).
  ticket_not_yours: "Another admin works on this ticket.",
  ticket_without_trip: "This ticket has no trip.",
  // "Still to trace": card payments down (server trips/service.ts:163, riders/feeStripe.ts:86, payments/stripe.ts needStripe).
  payments_unavailable: "The server could not do this right now. Try again in a moment.",
  // v0.18.297 approve after opening (papers, renewals, the bank paper).
  not_opened: "Open the file before you approve it.",
  // L-ADMIN-LANGUAGE (Rules REPORT-H2 open list, leading 05:43): the panel's existing words, not the server's English.
  server_busy: "The server could not do this right now. Try again in a moment.",
  setup_link_expired: "This link is not valid any more. Ask for a new one.",
  setup_link_used: "This link is not valid any more. Ask for a new one.",
  trip_not_found: "This trip was not found.",
  trip_over: "This trip is over. Pay a lost driver with the cancel or reassign bonus.",
  use_refund: "This trip is paid. Use a refund.",
  zone_scope: "This is outside your zones.",
} as const satisfies Record<string, MessageKey>;

/** A refusal without words of its own, in a panel that is not English: one sentence by the contract's error code. */
export const CODE_WORDS: Partial<Record<ErrorCode, MessageKey>> = {
  invalid_request: "The server refused a value. Check what you typed and try again.",
  not_found: "This was not found. Reload the page and try again.",
  otp_expired: "This link or code has expired. Ask for a new one.",
  conflict: "This is not possible right now. Reload the page to see what is true now.",
  unavailable: "The server could not do this right now. Try again in a moment.",
  upgrade_required: "This page is too old. Reload it.",
  invalid_transition: "This is not possible right now. Reload the page to see what is true now.",
  documents_not_approved: "This is not possible right now. Reload the page to see what is true now.",
  internal: "The server could not do this right now. Try again in a moment.",
};
