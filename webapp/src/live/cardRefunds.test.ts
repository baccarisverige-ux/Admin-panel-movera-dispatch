import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { CARD_REFUND_WORDS, cardRefundOf, failedCardRefundsOf, tripRefundLine, tripRefundsOf } from "./cardRefunds.ts";

/**
 * Server #467 (contract 0.18.245 cardPayments.refundDestinationCardRow.cardRefund; plan job 13): the true state of a card
 * refund. on_its_way = queued or not confirmed, sent = confirmed (sentAt), failed = refused, not_charged = nothing goes
 * back to the card, no field = not known. "Sent" is only said for sent.
 */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const row = (extra: Record<string, unknown>) => ({ refundId: "rf_1", tripId: "T1", amount: SEK(5000), status: "done", createdAt: "2026-12-22T20:00:00Z", destination: "card", ...extra });
const DICTIONARIES = { en, sv, fr } as unknown as Record<string, Record<string, string>>;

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
  const lines = rows.map((r) => tripRefundLine(r, fill, day));
  assert.deepEqual(lines.map((l) => l.state), [
    "On its way to the card",
    "Sent to the card <2026-12-22T21:00:00Z>",
    "Failed: the rider chooses again",
    "Not charged: nothing goes back to the card",
    "Not known yet",
    "The rider chooses where it goes",
    "Waiting for a second admin",
  ]);
  assert.deepEqual(lines.map((l) => l.where), ["Back to the card", "Back to the card", "Back to the card", "Back to the card", "Back to the card", null, null]);
  assert.deepEqual(lines.map((l) => l.warn), [false, false, true, false, false, false, false]);
  for (const l of lines.slice(0, 1).concat(lines.slice(2))) assert.ok(!/sent/i.test(l.state), l.state);
  // A card part smaller than the row: the line names what really goes to the card.
  const part = tripRefundsOf({ items: [row({ cardRefund: { state: "on_its_way", amount: SEK(3000) } })] })[0]!;
  assert.deepEqual(tripRefundLine(part, fill, day).amount, SEK(3000));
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
