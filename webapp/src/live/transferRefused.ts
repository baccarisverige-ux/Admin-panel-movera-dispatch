/**
 * Fable security H1, admin part (contract.json#cardPayments.transferRefused, openapi PayoutPaidCommand.reason): a driver
 * Connect transfer Stripe refused is not final. The payout stays pending and an open card alert names it:
 *   transfer_refused:card_payout:<payoutId>                 (the weekly payout)
 *   transfer_refused:card_hold_release:<payoutId>:<tripId>  (the release of a held share)
 * POST /admin/payouts/{payoutId}/paid closes it only with reason (5-500 characters, how it was paid). Without reason the
 * server answers 400 invalid_request reason_required; a payout whose transfer was not refused stays 409
 * paid_by_card_transfer. Every other Mark as paid sends {} exactly as before.
 */
import { ApiError } from "../api/httpClient.ts";
import { tr } from "../i18n/index.ts";
import { errorText } from "./format.ts";

export const PAID_REASON_MIN = 5;
export const PAID_REASON_MAX = 500;
export const PAID_REASON_LABEL = "Why mark it paid? (how it was paid)";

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

/** POST /admin/payouts/{payoutId}/paid: {} as always; { reason } only to close a refused transfer. */
export function postPayoutPaid(client: { post: (path: string, body: unknown) => Promise<unknown> }, payoutId: string, reason?: string | null): Promise<unknown> {
  const text = reason?.trim() ?? "";
  return client.post(`/admin/payouts/${encodeURIComponent(payoutId)}/paid`, text ? { reason: text } : {});
}

/** The Mark as paid refusals in the admin's language (reason_required here says what to write). */
export function markPaidErrorText(error: unknown): string {
  if (needsPaidReason(error)) return tr("Stripe refused the transfer of this payout. Write how it was paid to mark it paid.");
  return errorText(error);
}

/** A transfer_refused alert reads clearly and names the payout; every other alert keeps the server's title. */
export function cardAlertTitle(alert: { alertKey: string; title: string }): string {
  const refused = transferRefusedOf(alert.alertKey);
  if (!refused) return alert.title;
  return refused.tripId
    ? tr("Stripe refused the release of a held share: payout {0}, trip {1}", [refused.payoutId, refused.tripId])
    : tr("Stripe refused the transfer to the driver: payout {0}", [refused.payoutId]);
}
