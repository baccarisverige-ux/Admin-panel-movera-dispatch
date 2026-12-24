/**
 * Fable security C1 (contract.json#cardPayments.refundDestinationCard; openapi Refund.destination,
 * RefundPayoutItem.destination, RiderRefundDestination): the server writes a refund's card part with destination
 * "card": it goes back to the card, the rider chooses nothing and nobody sends it by hand. The admin only labels it.
 * Any other value (null = the rider still chooses, wallet / swish / bank, or a value this panel does not know) keeps
 * today's display; nothing here throws on an odd value.
 */
import { tr } from "../i18n/index.ts";
import { METHOD_NAMES } from "./cardRefunds.ts";
import { liveMoney } from "./format.ts";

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

type Amount = { amountMinor: number; currency: string };
const minorOf = (value: unknown): number | null => {
  const minor = value && typeof value === "object" ? (value as { amountMinor?: unknown }).amountMinor : undefined;
  return typeof minor === "number" && Number.isFinite(minor) ? minor : null;
};
type RefundTrip = { moneySplit?: { riderPaid?: unknown; tip?: unknown } };

/**
 * What is left to refund as far as the panel knows: the server's own "rider paid" (after the refunds) without the tip.
 * The server may allow less (a written-off card part, a lost dispute) and then says so itself. null = not sent.
 */
export function refundLeftOf(trip: unknown): number | null {
  const split = (trip as RefundTrip | null)?.moneySplit;
  const paid = minorOf(split?.riderPaid);
  return paid === null ? null : Math.max(0, paid - (minorOf(split?.tip) ?? 0));
}

/**
 * The line after "Give money back", only what the server's answer says. It answers with the card row when there is one,
 * else the row the rider chooses for (destination null), else the credit row (destination wallet: payment audit 9, Movera
 * credit goes back as credit at once); the answer's amount is that row's part only. sent = what the admin gave back and the
 * Movera credit used on the ride. After a card part the rest is what credit paid; where it goes is not in the answer
 * (a server before audit 9 lets the rider choose), so only what paid it is said.
 * cardLine: the trip page's "the card gets it back when the server sends it" line for a card trip, else null; never for a
 * row that is not the card's.
 * paidWith (row 986, decision 117): the ride's paymentMethod. A card part of an Apple Pay / Google Pay / other named
 * method ride says that method's name, as the trip's refund list does; card, unknown or missing keeps "Back to card".
 */
export function refundMadeNote(made: string, answer: unknown, cardLine: string | null, sent?: { amount: Amount; credit?: { amountMinor: number } }, paidWith?: string | null): string {
  const method = paidWith ? METHOD_NAMES[paidWith] ?? null : null;
  const row = (answer && typeof answer === "object" ? answer : {}) as { destination?: unknown; amount?: unknown };
  if (row.destination === "wallet") return `${made} ${tr("Back as Movera credit.")}`;
  const part = minorOf(row.amount);
  const rest = sent && part !== null ? sent.amount.amountMinor - part : 0;
  const label = refundDestinationLabel(row.destination);
  let where = label ? (method ? `${tr("Back to {0}", [method])}.` : `${label}.`) : null;
  if (sent && part !== null && rest > 0 && rest <= (minorOf(sent.credit) ?? 0)) {
    const amounts = [liveMoney({ amountMinor: part, currency: sent.amount.currency }), liveMoney({ amountMinor: rest, currency: sent.amount.currency })];
    if (label && method) where = tr("Back to {0}: {1}. The rest, {2}, was paid with Movera credit.", [method, ...amounts]);
    else if (label) where = tr("Back to card: {0}. The rest, {1}, was paid with Movera credit.", amounts);
    else if (row.destination === null) where = tr("The rider chooses where {0} goes. Back as Movera credit: {1}.", amounts);
  }
  return [made, where, row.destination === null ? null : cardLine].filter(Boolean).join(" ");
}
