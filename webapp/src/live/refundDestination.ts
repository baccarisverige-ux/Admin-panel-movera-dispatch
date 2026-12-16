/**
 * Fable security C1 (contract.json#cardPayments.refundDestinationCard; openapi Refund.destination,
 * RefundPayoutItem.destination, RiderRefundDestination): the server writes a refund's card part with destination
 * "card": it goes back to the card, the rider chooses nothing and nobody sends it by hand. The admin only labels it.
 * Any other value (null = the rider still chooses, wallet / swish / bank, or a value this panel does not know) keeps
 * today's display; nothing here throws on an odd value.
 */
import { tr } from "../i18n/index.ts";

export function isCardRefund(destination: unknown): boolean {
  return destination === "card";
}

/** "Back to card" for a card refund; null for every other value. */
export function refundDestinationLabel(destination: unknown): string | null {
  return isCardRefund(destination) ? tr("Back to card") : null;
}

/** A card refund is never marked paid by hand; other rows keep "Mark as paid". */
export function refundCanBeMarkedPaid(row: unknown): boolean {
  const destination = row && typeof row === "object" ? (row as { destination?: unknown }).destination : undefined;
  return !isCardRefund(destination);
}

/**
 * The line after "Give money back": the admin answer is the card row when there is one (destination card).
 * cardLine: the trip page's "the card gets it back when the server sends it" line for a card trip, else null.
 */
export function refundMadeNote(made: string, answer: unknown, cardLine: string | null): string {
  const destination = answer && typeof answer === "object" ? (answer as { destination?: unknown }).destination : undefined;
  const label = refundDestinationLabel(destination);
  const withLabel = label ? `${made} ${label}.` : made;
  return cardLine ? `${withLabel} ${cardLine}` : withLabel;
}
