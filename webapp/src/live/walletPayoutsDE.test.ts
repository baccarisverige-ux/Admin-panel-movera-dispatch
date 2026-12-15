import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cashShown, debtShown, savedAdjustment, waitingAdjustments, type PayoutAdjustment, type WeeklyPayout } from "./payoutAdjustments.ts";
import { liveMoney } from "./format.ts";

/**
 * Fable 2 D/E on the driver page "Weekly payouts" (contract.json#driverPayoutDetails):
 * D: cash he already has (cashReceived, 0 or above) and his debt (carried / fromLastWeek) are money taken off the payout:
 *    shown with a minus. Before: cash was shown as a plus amount and the debt was not shown at all.
 * E: a saved adjustment goes into the NEXT payout (payoutId null until the payout run), so the list read did not show it:
 *    it is now shown at once under "Next payout" from the save's answer, until a payout lists it.
 */
const UI = readFileSync(new URL("./LiveDriverPayouts.tsx", import.meta.url), "utf8");
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });

test("D: cash received is shown with a minus (0 stays 0)", () => {
  assert.equal(liveMoney(cashShown(SEK(12000))), "-120,00 kr");
  assert.equal(liveMoney(cashShown(SEK(0))), "0,00 kr");
  assert.equal(cashShown(undefined), undefined);
});

test("D: carried and last week's debt are shown with a minus; settled debt (paid to Movera) as sent", () => {
  assert.equal(liveMoney(debtShown({ amount: SEK(-5000), state: "carried" })), "-50,00 kr");
  assert.equal(liveMoney(debtShown({ amount: SEK(-2500), state: "fromLastWeek" })), "-25,00 kr");
  assert.equal(liveMoney(debtShown({ amount: SEK(2500), state: "fromLastWeek" })), "-25,00 kr", "taken off even if a server sent it unsigned");
  assert.equal(liveMoney(debtShown({ amount: SEK(3000), state: "settled" })), "30,00 kr");
  assert.equal(debtShown(undefined), undefined);
});

test("D: the payout table shows the cash and the debt through those helpers, with a Debt column", () => {
  assert.match(UI, /liveMoney\(cashShown\(p\.breakdown\?\.cashReceived\)\)/);
  assert.match(UI, /liveMoney\(debtShown\(p\.breakdown\.debt\)\)/);
  assert.match(UI, /tr\("Debt"\)/);
  assert.doesNotMatch(UI, /liveMoney\(p\.breakdown\?\.cashReceived\)/, "never the plain (plus) cash amount");
});

const line = (adjustmentId: string, amountMinor: number): PayoutAdjustment => ({ adjustmentId, type: "bonus", label: "Helgbonus", amount: SEK(amountMinor), createdAt: "2026-12-15T10:00:00Z", payoutId: null });
const payout = (adjustments: PayoutAdjustment[]): WeeklyPayout => ({ payoutId: "po1", amount: SEK(100000), status: "pending", periodStart: "2026-12-08T00:00:00Z", periodEnd: "2026-12-15T00:00:00Z", adjustments });

test("E: a saved adjustment is shown at once until a payout lists it (then only there)", () => {
  const saved = [line("adj_1", 5000), line("adj_2", -3000)];
  assert.deepEqual(waitingAdjustments(saved, []).map((a) => a.adjustmentId), ["adj_1", "adj_2"], "before the run: both waiting");
  assert.deepEqual(waitingAdjustments(saved, [payout([{ ...line("adj_1", 5000), payoutId: "po1" }])]).map((a) => a.adjustmentId), ["adj_2"], "after the run: only the one not in a payout");
});

test("E: the line comes from the save's answer (201 PayoutAdjustment), else from what was sent", () => {
  const body = { type: "correction" as const, amount: SEK(-3000), reason: "Fel tur", tripId: "T12" };
  const answer = { ...line("adj_9", -3000), type: "correction" as const, label: "Fel tur" };
  assert.deepEqual(savedAdjustment(answer, body, "local-k", "2026-12-15T10:00:00Z"), answer);
  assert.deepEqual(savedAdjustment(null, body, "local-k", "2026-12-15T10:00:00Z"), { adjustmentId: "local-k", type: "correction", label: "Fel tur", tripId: "T12", amount: SEK(-3000), createdAt: "2026-12-15T10:00:00Z", payoutId: null });
});

test("E: the driver view keeps the saved line and shows it under Next payout right after the save", () => {
  const send = UI.slice(UI.indexOf("async function send()"), UI.indexOf("const items ="));
  assert.match(send, /savedAdjustment\(answer, asking!/);
  // Fable 2 follow-up D: the waiting list is the server's (walletPayoutsCD.test.ts); the saved line goes on top of it at once.
  assert.match(send, /setQueryData<PayoutAdjustment\[\]>\(waitingAdjustmentsKey\(driverId\), \(server\) => withJustSaved\(server, line\)\)/);
  assert.match(UI, /waitingAdjustments\(pending\.data \?\? \[\], items\)/);
  assert.match(UI, /data-testid="driver-payouts-next"/);
  assert.match(UI, /data-testid="waiting-adjustments"/);
});
