import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { CARD_REFUND_WORDS, cardRefundOf, failedCardRefundsOf, tripRefundLine, tripRefundsOf } from "./cardRefunds.ts";
const fill117 = (k: string, args: readonly (string | number)[] = []) => k.replace(/\{(\d)\}/g, (_, n: string) => String(args[Number(n)] ?? ""));

/**
 * Server #467 (contract 0.18.245 cardPayments.refundDestinationCardRow.cardRefund; plan job 13): the true state of a card
 * refund. on_its_way = queued or not confirmed, sent = confirmed (sentAt), failed = refused, not_charged = nothing goes
 * back to the card, no field = not known. "Sent" is only said for sent.
 */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const row = (extra: Record<string, unknown>) => ({ refundId: "rf_1", tripId: "T1", amount: SEK(5000), status: "done", createdAt: "2026-12-22T20:00:00Z", destination: "card", ...extra });
const DICTIONARIES = { en, sv, fr } as unknown as Record<string, Record<string, string>>;

/** Contract 0.18.293 (second check of #535): given back by hand is its own state; never "sent", never "Back to the card". */
test("0.18.293 cardRefund given_back: its own words with the day, no place, not sent", () => {
  const at = "2026-12-23T10:00:00Z";
  assert.deepEqual(cardRefundOf({ state: "given_back", givenBackAt: at }), { state: "given_back", givenBackAt: at });
  assert.equal(cardRefundOf({ state: "given_back" }), null);
  const line = tripRefundLine(tripRefundsOf({ items: [row({ cardRefund: { state: "given_back", givenBackAt: at } })] })[0]!, (k, v) => (v ? k.replace("{0}", v[0]!) : k), (iso) => iso.slice(0, 10), "card");
  assert.equal(line.where, null);
  assert.equal(line.state, "Given back outside Movera 2026-12-23");
  assert.equal(line.warn, false);
});

test("0.18.293 feeRows: the refund of a cancel or no-show fee cannot be marked as given back", () => {
  const f = (failureId: string) => failedCardRefundsOf({ items: [{ failureId, tripId: "T1", riderId: "R1", amount: SEK(5000), createdAt: "2026-12-22T20:05:00Z", canLetChoose: false }] })[0]!;
  assert.equal(f("fee_refund:re_1").canMarkGivenBack, false);
  assert.equal(f("ride_refund:T1:rfd_1:pi_1").canMarkGivenBack, true);
});

test("cardRefund: the four states, sentAt only with sent, anything else is not known", () => {
  assert.deepEqual(cardRefundOf({ state: "on_its_way" }), { state: "on_its_way" });
  assert.deepEqual(cardRefundOf({ state: "sent", sentAt: "2026-12-22T21:00:00Z" }), { state: "sent", sentAt: "2026-12-22T21:00:00Z" });
  assert.deepEqual(cardRefundOf({ state: "failed" }), { state: "failed" });
  assert.deepEqual(cardRefundOf({ state: "not_charged" }), { state: "not_charged" });
  assert.deepEqual(cardRefundOf({ state: "on_its_way", amount: SEK(3000) }), { state: "on_its_way", amount: SEK(3000) });
  for (const raw of [undefined, null, {}, { state: "refunded" }, { state: "sent" }, "sent"]) assert.equal(cardRefundOf(raw), null, JSON.stringify(raw));
});

test("Refunds of this trip: one line each, amount, back to the card and its state; sent only when confirmed", () => {
  const rows = tripRefundsOf({ items: [
    row({ refundId: "a", cardRefund: { state: "on_its_way" } }),
    row({ refundId: "b", cardRefund: { state: "sent", sentAt: "2026-12-22T21:00:00Z" } }),
    row({ refundId: "c", cardRefund: { state: "failed" } }),
    row({ refundId: "d", cardRefund: { state: "not_charged" } }),
    row({ refundId: "e" }),
    row({ refundId: "f", destination: null }),
    row({ refundId: "g", status: "pending_approval", destination: null }),
    { refundId: "broken" },
  ] });
  assert.deepEqual(rows.map((r) => r.refundId), ["a", "b", "c", "d", "e", "f", "g"]);
  const day = (iso: string) => `<${iso}>`;
  const fill = (k: string, args: string[] = []) => k.replace(/\{(\d)\}/g, (_, n: string) => args[Number(n)] ?? "");
  const lines = rows.map((r) => tripRefundLine(r, fill, day, "card"));
  assert.deepEqual(lines.map((l) => l.state), [
    "On its way",
    "Sent <2026-12-22T21:00:00Z>",
    "Failed: the rider chooses again",
    "Not charged: nothing goes back",
    "Not known yet",
    null,
    "Waiting for a second admin",
  ]);
  assert.deepEqual(lines.map((l) => l.where), ["Back to the card", "Back to the card", "Back to the card", "Back to the card", "Back to the card", "The rider chooses where it goes", null]);
  assert.deepEqual(lines.map((l) => l.warn), [false, false, true, false, false, false, false]);
  for (const l of [lines[0]!, ...lines.slice(2)]) assert.ok(!/sent/i.test(l.state ?? ""), String(l.state));
  // A card part smaller than the row: the line keeps the whole amount and names both parts (L (c) below).
  const part = tripRefundsOf({ items: [row({ cardRefund: { state: "on_its_way", amount: SEK(3000) } })] })[0]!;
  assert.deepEqual(tripRefundLine(part, fill, day).amount, SEK(5000));
  assert.deepEqual(tripRefundLine(part, fill, day).split, { toPlace: SEK(3000), toDebt: SEK(2000) });
});

test("Card refunds that failed: the server's list, a bad line left out", () => {
  const items = failedCardRefundsOf({ items: [
    { failureId: "op1", tripId: "T1", riderId: "R1", riderName: "Sara", amount: SEK(5000), createdAt: "2026-12-22T20:00:00Z", canLetChoose: true },
    { failureId: "op2", tripId: "T2", riderId: "R2", amount: SEK(700), createdAt: "2026-12-21T20:00:00Z", canLetChoose: false },
    { failureId: "op3", tripId: "T3" },
  ] });
  assert.deepEqual(items.map((i) => [i.failureId, i.riderName ?? null, i.canLetChoose]), [["op1", "Sara", true], ["op2", null, false]]);
  assert.deepEqual(failedCardRefundsOf(null), []);
});

test("every word has sv and fr", () => {
  for (const words of Object.values(CARD_REFUND_WORDS)) {
    for (const [language, dict] of Object.entries(DICTIONARIES)) {
      assert.ok(dict[words], `${language}: ${words}`);
      if (language !== "en") assert.notEqual(dict[words], words, `${language}: ${words}`);
    }
  }
});

// H's NO (REPORT-H, cardRefunds.ts:71) and the owner's decision 111 (ANSWERS-B 23:49): a card refund goes back to what
// the ride was paid with; wallet, swish and bank are the real place; only destination null is the rider's choice.
test("where each refund goes: the card or Apple Pay / Google Pay as paid, credit, Swish, bank; null is the only choice", () => {
  const where = (destination: string | null, paidWith: string | null) =>
    tripRefundLine(tripRefundsOf({ items: [row({ destination, cardRefund: destination === "card" ? { state: "on_its_way" } : undefined })] })[0]!, fill117, (iso) => iso, paidWith);
  assert.equal(where("wallet", "card").where, "Back to the Movera credit", "H's probe: a wallet refund is not the rider's choice");
  assert.equal(where("wallet", "card").state, null);
  assert.equal(where("swish", "cash").where, "To Swish");
  assert.equal(where("bank", "cash").where, "To the bank account");
  assert.equal(where(null, "cash").where, "The rider chooses where it goes");
  assert.equal(where("card", "card").where, "Back to the card");
  assert.equal(where("card", "apple_pay").where, "Back to Apple Pay");
  assert.equal(where("card", "google_pay").where, "Back to Google Pay");
  // Decision 117 replaces decision 111's "not known: the card": a method that is not known is never called the card.
  assert.equal(where("card", null).where, "Back to how the ride was paid", "the way it was paid not known");
  for (const destination of ["wallet", "swish", "bank", "card"]) assert.notEqual(where(destination, "card").where, "The rider chooses where it goes", destination);
  assert.equal(where("card", "apple_pay").state, "On its way");
});

// L's three points on 22b78d7c (ANSWERS via session A, 00:10).
test("L (c): a 240 refund whose card part is 190 shows 240, the 190 back to the card and the 50 that lowered the open card debt", () => {
  const r = tripRefundsOf({ items: [row({ amount: SEK(24000), cardRefund: { state: "on_its_way", amount: SEK(19000) } })] })[0]!;
  const line = tripRefundLine(r, (k) => k, (iso) => iso, "card");
  assert.deepEqual(line.amount, SEK(24000));
  assert.deepEqual(line.split, { toPlace: SEK(19000), toDebt: SEK(5000) });
  const whole = tripRefundLine(tripRefundsOf({ items: [row({ cardRefund: { state: "on_its_way", amount: SEK(5000) } })] })[0]!, (k) => k, (iso) => iso, "card");
  assert.equal(whole.split, null, "the same amount: nothing went to a debt");
});
test("L (a): a destination the panel does not know is not the rider's choice", () => {
  const line = tripRefundLine(tripRefundsOf({ items: [row({ destination: "paypal" })] })[0]!, (k) => k, (iso) => iso, "card");
  assert.equal(line.where, "Where it goes is not known");
});
test("L (b): a rejected refund goes nowhere: no place, only Rejected; waiting with nothing chosen says only that it waits", () => {
  const rejected = tripRefundLine(tripRefundsOf({ items: [row({ status: "rejected", destination: null })] })[0]!, (k) => k, (iso) => iso, "card");
  assert.equal(rejected.where, null);
  assert.equal(rejected.state, "Rejected");
  const rejectedCard = tripRefundLine(tripRefundsOf({ items: [row({ status: "rejected", destination: "card" })] })[0]!, (k) => k, (iso) => iso, "card");
  assert.equal(rejectedCard.where, null);
  const waiting = tripRefundLine(tripRefundsOf({ items: [row({ status: "pending_approval", destination: null })] })[0]!, (k) => k, (iso) => iso, "card");
  assert.equal(waiting.where, null);
  assert.equal(waiting.state, "Waiting for a second admin");
});

// Decision 117 (ANSWERS-B 2026-12-23 00:32): "With the same method he pay", ANY method, by the method's own name.
test("decision 117: a card-type refund goes back to the method the ride was paid with, each by its own name", () => {
  const place = (paidWith: string | null | undefined) => tripRefundLine(tripRefundsOf({ items: [row({ cardRefund: { state: "on_its_way" } })] })[0]!, fill117, (iso) => iso, paidWith).where;
  const cases: Array<[string, string]> = [
    ["card", "Back to the card"],
    ["apple_pay", "Back to Apple Pay"],
    ["google_pay", "Back to Google Pay"],
    ["klarna", "Back to Klarna"],
    ["revolut_pay", "Back to Revolut Pay"],
    ["link", "Back to Link"],
    ["swish", "Back to Swish"],
    ["paypal", "Back to PayPal"],
  ];
  for (const [method, words] of cases) assert.equal(place(method), words, method);
});
test("decision 117: an unknown method shows its own name, never the card and never the rider's choice", () => {
  const place = (paidWith: string | null | undefined) => tripRefundLine(tripRefundsOf({ items: [row({ cardRefund: { state: "on_its_way" } })] })[0]!, fill117, (iso) => iso, paidWith).where;
  assert.equal(place("twint"), "Back to twint");
  assert.equal(place("amazon_pay"), "Back to amazon pay");
  for (const missing of [null, undefined, ""]) assert.equal(place(missing), "Back to how the ride was paid", String(missing));
});
