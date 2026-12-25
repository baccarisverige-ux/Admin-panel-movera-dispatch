import type { MessageKey } from "../i18n/index.ts";

/**
 * Server #467 (contract 0.18.245 cardPayments.refundDestinationCardRow.cardRefund; plan job 13): the true state of a card
 * refund, as the server sends it on each refund row (GET /admin/refunds?tripId=…, Refund.cardRefund):
 * on_its_way = queued or not yet confirmed by Stripe; sent = confirmed (sentAt); failed = refused, the rider chooses
 * again; not_charged = nothing goes back to the card; given_back (0.18.293) = marked as given back outside Movera
 * (givenBackAt); no field = not known. "Sent" is only ever said for sent.
 * And the server's list of card refunds that failed (GET /admin/refunds/card-failed, finance.read; server main d558e1fc,
 * not yet in the contract): one line each, with its one button Let the rider choose.
 */
export type Money = { amountMinor: number; currency: string };
export type CardRefund = { state: "on_its_way" | "failed" | "not_charged"; amount?: Money } | { state: "sent"; sentAt: string; amount?: Money } | { state: "given_back"; givenBackAt: string; amount?: Money };
export type TripRefund = { refundId: string; amount: Money; status: string; createdAt: string; destination: string | null; cardRefund: CardRefund | null };
export type FailedCardRefund = { failureId: string; tripId: string; riderId: string; riderName?: string; amount: Money; createdAt: string; canLetChoose: boolean; canMarkGivenBack: boolean };

export const CARD_REFUND_WORDS = {
  heading: "Refunds of this trip",
  toCard: "Back to the card",
  toMethod: "Back to {0}",
  toPaidMethod: "Back to how the ride was paid",
  toCredit: "Back to the Movera credit",
  toSwish: "To Swish",
  toBank: "To the bank account",
  onItsWay: "On its way",
  sent: "Sent {0}",
  failed: "Failed: the rider chooses again",
  notCharged: "Not charged: nothing goes back",
  notKnown: "Not known yet",
  riderChooses: "The rider chooses where it goes",
  placeNotKnown: "Where it goes is not known",
  toDebt: "{0} lowered the open card debt",
  failedHeading: "Card refunds that failed",
  failedNote: "The card did not take these refunds, and they are never sent to the card again. Let the rider choose where the money goes: the rider is told in the app.",
  letChoose: "Let the rider choose",
  noRow: "No refund to change: check it in Stripe",
  none: "No card refunds that failed.",
  done: "The rider can choose now.",
  whatToDo: "What to do",
  // Leading 09:41 + 09:49 (contract 0.18.254 cardRefundFailedAdmin.givenBack): the owner's button words (Q42); the line and the done words are drafts.
  givenBack: "It is given back",
  givenBackWhole: "Only for the whole refund of {0}: the money already reached the rider outside Movera. There is no part amount.",
  givenBackDone: "Marked as given back.",
  givenBackState: "Given back outside Movera {0}",
} as const satisfies Record<string, MessageKey>;

const isMoney = (v: unknown): v is Money => typeof v === "object" && v !== null && Number.isInteger((v as Money).amountMinor) && typeof (v as Money).currency === "string";
const str = (v: unknown): v is string => typeof v === "string" && v.length > 0;

export function cardRefundOf(raw: unknown): CardRefund | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const amount = isMoney(r["amount"]) ? { amount: r["amount"] } : {};
  if (r["state"] === "sent") return str(r["sentAt"]) ? { state: "sent", sentAt: r["sentAt"], ...amount } : null;
  if (r["state"] === "given_back") return str(r["givenBackAt"]) ? { state: "given_back", givenBackAt: r["givenBackAt"], ...amount } : null;
  if (r["state"] === "on_its_way" || r["state"] === "failed" || r["state"] === "not_charged") return { state: r["state"], ...amount };
  return null;
}

function itemsOf(raw: unknown): Record<string, unknown>[] {
  const items = (raw as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items.filter((i): i is Record<string, unknown> => typeof i === "object" && i !== null) : [];
}

export function tripRefundsOf(raw: unknown): TripRefund[] {
  return itemsOf(raw).flatMap((r) => {
    if (!str(r["refundId"]) || !isMoney(r["amount"]) || !str(r["status"]) || !str(r["createdAt"])) return [];
    return [{ refundId: r["refundId"], amount: r["amount"], status: r["status"], createdAt: r["createdAt"], destination: str(r["destination"]) ? r["destination"] : null, cardRefund: cardRefundOf(r["cardRefund"]) }];
  });
}

/** 0.18.293 cardRefundFailedAdmin.feeRows: a cancel or no-show fee; the server refuses "given back" for it (404). */
const FEE_REFUND = "fee_refund:";

export function failedCardRefundsOf(raw: unknown): FailedCardRefund[] {
  return itemsOf(raw).flatMap((r) => {
    if (!str(r["failureId"]) || !str(r["tripId"]) || !str(r["riderId"]) || !isMoney(r["amount"]) || !str(r["createdAt"])) return [];
    return [{ failureId: r["failureId"], tripId: r["tripId"], riderId: r["riderId"], ...(str(r["riderName"]) ? { riderName: r["riderName"] } : {}), amount: r["amount"], createdAt: r["createdAt"], canLetChoose: r["canLetChoose"] === true, canMarkGivenBack: !r["failureId"].startsWith(FEE_REFUND) }];
  });
}

type T = (key: string, args?: string[]) => string;
/**
 * Where a refund goes (H's NO on 52a698cb; owner decision 111, ANSWERS-B 23:49): the card part goes back to what the
 * ride was paid with (the card, Apple Pay or Google Pay); wallet = the Movera credit used on the ride; swish / bank = the
 * place the rider chose; only null is still the rider's choice.
 */
/** Decision 117: the methods' own names (brand names, the same in every language). */
const METHOD_NAMES: Readonly<Record<string, string>> = { apple_pay: "Apple Pay", google_pay: "Google Pay", klarna: "Klarna", revolut_pay: "Revolut Pay", link: "Link", swish: "Swish", paypal: "PayPal" };

/**
 * Decision 117 ("With the same method he pay", any method): a card-type refund goes back to what the ride was paid
 * with, by that method's own name; a method added later shows its own id. Not known = how the ride was paid, never
 * "the card" and never the rider's choice.
 */
export function refundMethodPlace(paidWith: string | null | undefined): { text: string; values?: string[] } {
  if (!paidWith) return { text: CARD_REFUND_WORDS.toPaidMethod };
  if (paidWith === "card") return { text: CARD_REFUND_WORDS.toCard };
  if (paidWith === "wallet") return { text: CARD_REFUND_WORDS.toCredit };
  return { text: CARD_REFUND_WORDS.toMethod, values: [METHOD_NAMES[paidWith] ?? paidWith.replace(/_/g, " ")] };
}

export function refundPlace(destination: string | null, paidWith: string | null | undefined): { text: string; values?: string[] } {
  if (destination === "card") return refundMethodPlace(paidWith);
  if (destination === "wallet") return { text: CARD_REFUND_WORDS.toCredit };
  if (destination === "swish") return { text: CARD_REFUND_WORDS.toSwish };
  if (destination === "bank") return { text: CARD_REFUND_WORDS.toBank };
  // L (a): a destination the panel does not know is never "the rider chooses"; only null is.
  return { text: destination === null ? CARD_REFUND_WORDS.riderChooses : CARD_REFUND_WORDS.placeNotKnown };
}
/**
 * One line of Refunds of this trip: the refund's whole amount, where it goes, and for the card part its state.
 * L (c): when the card part is smaller than the refund, the rest first lowered the rider's open card debt (server
 * cardRefundStates): split names both, so no money is missing from the line. L (b): a rejected refund goes nowhere,
 * and one waiting for a second admin with nothing chosen yet only waits: no place for either.
 */
export function tripRefundLine(r: TripRefund, t: T, day: (iso: string) => string, paidWith?: string | null): { amount: Money; where: string | null; state: string | null; warn: boolean; split: { toPlace: Money; toDebt: Money } | null } {
  const amount = r.amount;
  const part = r.cardRefund?.amount;
  const split = part && part.currency === amount.currency && part.amountMinor < amount.amountMinor ? { toPlace: part, toDebt: { amountMinor: amount.amountMinor - part.amountMinor, currency: amount.currency } } : null;
  if (r.status === "rejected") return { amount, where: null, state: t("Rejected"), warn: false, split: null };
  const place = refundPlace(r.destination, paidWith);
  const where = r.status === "pending_approval" && r.destination === null ? null : t(place.text, place.values);
  if (r.status === "pending_approval") return { amount, where, state: t("Waiting for a second admin"), warn: false, split: null };
  if (r.destination !== "card") return { amount, where, state: null, warn: false, split: null };
  const c = r.cardRefund;
  const card = (state: string, warn = false) => ({ amount, where, state, warn, split });
  if (!c) return card(t(CARD_REFUND_WORDS.notKnown));
  if (c.state === "sent") return card(t(CARD_REFUND_WORDS.sent, [day(c.sentAt)]));
  // Not "Back to the card": it went another way.
  if (c.state === "given_back") return { ...card(t(CARD_REFUND_WORDS.givenBackState, [day(c.givenBackAt)])), where: null };
  if (c.state === "failed") return card(t(CARD_REFUND_WORDS.failed), true);
  if (c.state === "not_charged") return card(t(CARD_REFUND_WORDS.notCharged));
  return card(t(CARD_REFUND_WORDS.onItsWay));
}
