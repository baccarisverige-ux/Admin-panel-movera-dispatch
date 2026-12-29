/**
 * Fable security H1, admin part (contract.json#cardPayments.transferRefused, openapi PayoutPaidCommand.reason): a driver
 * Connect transfer Stripe refused is not final. The payout stays pending and an open card alert names it:
 *   transfer_refused:card_payout:<payoutId>                 (the weekly payout)
 *   transfer_refused:card_hold_release:<payoutId>:<tripId>  (the release of a held share)
 * POST /admin/payouts/{payoutId}/paid closes it only with reason (5-500 characters, how it was paid). Without reason the
 * server answers 400 invalid_request reason_required; a payout whose transfer was not refused stays 409
 * paid_by_card_transfer; one that was claimed and that Stripe does not have, while its zone's bank payouts are off, asks for
 * the reason too (details not_sent). Every other Mark as paid sends {} exactly as before. Re-check: while the card job runs the close
 * is 409 conflict card_job_running (nothing closed): the typed reason stays so the admin presses again.
 */
import { ApiError } from "../api/httpClient.ts";
import { tr } from "../i18n/index.ts";
import { cardAlertWords } from "./cardAlertWords.ts";
import { errorText } from "./format.ts";
import { moneyPost } from "./moneyKey.ts";

export const PAID_REASON_MIN = 5;
export const PAID_REASON_MAX = 500;
export const PAID_REASON_LABEL = "Why mark it paid? (how it was paid)";
/** Fable H1 re-check: by hand the FULL amount counts as paid; older cash commission is not netted (settled apart). */
export const PAID_REASON_HELP = "Marked paid by hand, the full payout amount counts as paid: older cash commission the driver owes is not taken from it as the card transfer would.";

const PREFIX = "transfer_refused:";

/** The payout (and, for a held share, the trip) a transfer_refused alert key names; null for any other key. */
export function transferRefusedOf(alertKey: unknown): { payoutId: string; tripId: string | null } | null {
  if (typeof alertKey !== "string" || !alertKey.startsWith(PREFIX)) return null;
  const [kind, payoutId, ...rest] = alertKey.slice(PREFIX.length).split(":");
  if (!payoutId) return null;
  if (kind === "card_payout") return rest.length === 0 ? { payoutId, tripId: null } : null;
  if (kind === "card_hold_release") {
    const tripId = rest.join(":");
    return tripId ? { payoutId, tripId } : null;
  }
  return null;
}

/** The payouts with an open transfer_refused card alert. Odd rows are skipped. */
export function refusedPayoutIds(alerts: unknown): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(alerts)) return ids;
  for (const row of alerts) {
    if (!row || typeof row !== "object") continue;
    const { alertKey, closedAt } = row as { alertKey?: unknown; closedAt?: unknown };
    const refused = transferRefusedOf(alertKey);
    if (refused && !closedAt) ids.add(refused.payoutId);
  }
  return ids;
}

/** Why the reason cannot be sent yet; null when it is 5 to 500 characters (trimmed). */
export function paidReasonIssue(text: string): string | null {
  const length = text.trim().length;
  if (length < PAID_REASON_MIN || length > PAID_REASON_MAX) return tr("Write {0} to {1} characters.", [PAID_REASON_MIN, PAID_REASON_MAX]);
  return null;
}

/** The server refused Mark as paid because the refused transfer needs a reason. */
export function needsPaidReason(error: unknown): boolean {
  return error instanceof ApiError && error.status === 400 && error.reason === "reason_required";
}

/** POST /admin/payouts/{payoutId}/paid: {} as always; { reason } only to close a refused transfer or fleet money paid outside Movera. */
export function postPayoutPaid(client: { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T> }, payoutId: string, reason?: string | null, confirmBankHold = false): Promise<unknown> {
  const text = reason?.trim() ?? "";
  // v0.18.226 (contract.json#payoutHold.bankChange.markPaidByHand): sent only after the admin confirmed the warning.
  return moneyPost(client, `payout-paid:${payoutId}`, `/admin/payouts/${encodeURIComponent(payoutId)}/paid`, { ...(text ? { reason: text } : {}), ...(confirmBankHold ? { confirmBankHold: true } : {}) });
}

/** The Mark as paid refusals in the admin's language (reason_required here says what to write). */
/** The server's own word that the money is a fleet's (400 reason_required, details ["company"]): also for a driver this page did not read. */
export const isFleetMoney = (error: unknown): boolean => needsPaidReason(error) && Boolean((error as ApiError).details?.includes("company"));

/** v0.18.343 (contract.json#priceDisplay.payoutSummary.markPaidBelowZero): Mark as paid is for money Movera sends; a payout below 0 is settled with "Driver paid Movera". */
export const belowZero = (payout: { amount: { amountMinor: number } } | undefined): boolean => Boolean(payout && payout.amount.amountMinor < 0);

export function markPaidErrorText(error: unknown, fleetMoney = false): string {
  if (error instanceof ApiError && error.reason === "payout_below_zero") return tr("This driver owes Movera on this payout. Use \"Driver paid Movera\" with the amount received.");
  if (needsPaidReason(error) && (fleetMoney || isFleetMoney(error))) return tr("Write how the fleet was paid to mark it paid.");
  // contract.json#bankPayouts.notSentByHand: claimed, but Stripe has no transfer for it. PROPOSED words.
  if (needsPaidReason(error) && (error as ApiError).details?.includes("not_sent")) return tr("Stripe has no transfer for this payout. Write how it was paid to mark it paid.");
  if (needsPaidReason(error)) return tr("Stripe refused this payout's transfer. Write how it was paid to mark it paid.");
  return errorText(error);
}

/** A transfer_refused alert names the payout; the other known keys have their words; an unknown key keeps the server's title. */
export function cardAlertTitle(alert: { alertKey: string; title: string }): string {
  const refused = transferRefusedOf(alert.alertKey);
  if (!refused) return cardAlertWords(alert.alertKey) ?? alert.title;
  return refused.tripId
    ? tr("Stripe refused the release of a held share: payout {0}, trip {1}", [refused.payoutId, refused.tripId])
    : tr("Stripe refused the transfer to the driver: payout {0}", [refused.payoutId]);
}

/** Whether the picked payout needs the reason: not paid, and the server asked (400), its open alert is known, or the driver left a fleet with money earned there. */
export function needsReasonFor(payout: { payoutId: string; status: string } | undefined, reasonAsked: ReadonlySet<string>, refusedIds: ReadonlySet<string>, fleetMoney = false): boolean {
  if (!payout || payout.status === "paid") return false;
  return fleetMoney || reasonAsked.has(payout.payoutId) || refusedIds.has(payout.payoutId);
}

export type MarkPaidState = { reasonAsked: ReadonlySet<string>; reason: string };

/**
 * The reason field after a Mark as paid: success forgets the ask and the text (the closed alert is re-read);
 * 400 reason_required asks for it; any other refusal (card_job_running included) keeps the typed text to press again.
 */
export function markPaidOutcome(state: MarkPaidState, payoutId: string, result: { ok: true } | { ok: false; error: unknown }): MarkPaidState {
  if (result.ok) {
    const reasonAsked = new Set(state.reasonAsked);
    reasonAsked.delete(payoutId);
    return { reasonAsked, reason: "" };
  }
  if (needsPaidReason(result.error) && !state.reasonAsked.has(payoutId)) return { ...state, reasonAsked: new Set(state.reasonAsked).add(payoutId) };
  return state;
}

/**
 * v0.18.343 round 2 (contract.json#debtModel.driverOwesNetting.view): the part of a payout paid by hand that settled the
 * driver's minus payouts ("of which settled against debt"); null when absent (an older server), 0 or another currency.
 */
export function settledAgainstDebt(payout: { amount: { currency: string }; settledAgainstDebt?: { amountMinor: number; currency: string } } | undefined): { amountMinor: number; currency: string } | null {
  const s = payout?.settledAgainstDebt;
  return s && s.amountMinor > 0 && s.currency === payout.amount.currency ? s : null;
}
