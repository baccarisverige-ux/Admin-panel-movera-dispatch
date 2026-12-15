import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { errorText, liveMoney } from "./format.ts";
import { adjustmentPath, payoutShown, readWaitingAdjustments, withJustSaved, type PayoutAdjustment, type PayoutBreakdown, type WeeklyPayout } from "./payoutAdjustments.ts";

/**
 * Driver page › Weekly payouts, Fable 2 follow-up (contract.json#driverPayoutDetails):
 * C: breakdown.debt fromLastWeek = older debt this payout pays; Payout.amount is NOT changed by it (the transfer is
 *    Payout.amount - fromLastWeek). The table showed Payout.amount, more than the driver gets. Now the shown payout
 *    already takes that debt off.
 * D: the adjustments not in a payout yet came from a browser-session list (gone on reload, unseen by another admin).
 *    Now they are the server's: GET /admin/drivers/{driverId}/payout-adjustments { items } (finance.read). The POST's
 *    409 duplicate_adjustment (same type, amount, reason and trip still unpaid) says so clearly (en/sv/fr).
 */
const UI = readFileSync(new URL("./LiveDriverPayouts.tsx", import.meta.url), "utf8");
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const payout = (amount: number, debt?: NonNullable<PayoutBreakdown["debt"]>): WeeklyPayout => ({
  payoutId: "po1", amount: SEK(amount), status: "pending", periodStart: "2026-12-08T00:00:00Z", periodEnd: "2026-12-15T00:00:00Z",
  breakdown: { rides: SEK(100000), tips: SEK(5000), ridesAndTips: SEK(105000), cashReceived: SEK(12000), moveraGets: SEK(20000), ...(debt ? { debt } : {}) },
});

test("C: the payout shown takes off the debt from last week (what the driver gets)", () => {
  assert.equal(liveMoney(payoutShown(payout(93000, { amount: SEK(-8000), state: "fromLastWeek" }))), "850,00 kr");
  assert.equal(liveMoney(payoutShown(payout(93000, { amount: SEK(8000), state: "fromLastWeek" }))), "850,00 kr", "also when a server sent it unsigned");
});

test("C: carried and settled debt are already inside Payout.amount: shown as the server's amount", () => {
  assert.equal(liveMoney(payoutShown(payout(-5000, { amount: SEK(-5000), state: "carried" }))), "-50,00 kr");
  assert.equal(liveMoney(payoutShown(payout(96000, { amount: SEK(3000), state: "settled" }))), "960,00 kr");
  assert.equal(liveMoney(payoutShown(payout(93000))), "930,00 kr");
});

test("C: the table's Payout column is the shown payout", () => {
  assert.match(UI, /liveMoney\(payoutShown\(p\)\)/);
  assert.doesNotMatch(UI, /liveMoney\(p\.amount\)/);
});

const adj = (adjustmentId: string, amountMinor: number, payoutId: string | null = null): PayoutAdjustment => ({ adjustmentId, type: "bonus", label: "Helgbonus", amount: SEK(amountMinor), createdAt: "2026-12-15T10:00:00Z", payoutId });

test("D: the waiting adjustments are read from the server (GET payout-adjustments), newest first as sent", async () => {
  const asked: string[] = [];
  const client = { json: async <T,>(path: string) => { asked.push(path); return { items: [adj("adj_2", -3000), adj("adj_1", 5000)] } as T; } };
  const items = await readWaitingAdjustments(client, "D 1001");
  assert.deepEqual(asked, [adjustmentPath("D 1001")]);
  assert.equal(asked[0], "/admin/drivers/D%201001/payout-adjustments");
  assert.deepEqual(items.map((item) => item.adjustmentId), ["adj_2", "adj_1"]);
  const odd = { json: async <T,>() => ({ items: [adj("adj_3", 100, "po_9"), adj("adj_4", 200)], extra: 1 }) as T };
  assert.deepEqual((await readWaitingAdjustments(odd, "D1")).map((item) => item.adjustmentId), ["adj_4"], "one already in a payout is not waiting");
  const empty = { json: async <T,>() => ({}) as T };
  assert.deepEqual(await readWaitingAdjustments(empty, "D1"), []);
});

test("D: the just-saved adjustment shows at once on top, and once the server lists it only once", () => {
  const server = [adj("adj_1", 5000)];
  assert.deepEqual(withJustSaved(server, adj("adj_9", 100)).map((item) => item.adjustmentId), ["adj_9", "adj_1"]);
  assert.deepEqual(withJustSaved([adj("adj_9", 100), ...server], adj("adj_9", 100)).map((item) => item.adjustmentId), ["adj_9", "adj_1"]);
  assert.deepEqual(withJustSaved(undefined, adj("adj_9", 100)).map((item) => item.adjustmentId), ["adj_9"]);
});

test("D: the driver view reads the waiting list from the server, not a session list, and re-reads it after a save", () => {
  assert.match(UI, /queryKey: waitingAdjustmentsKey\(driverId\)/);
  assert.match(UI, /readWaitingAdjustments\(live!\.client, driverId\)/);
  assert.doesNotMatch(UI, /useState<PayoutAdjustment\[\]>/, "no browser-session list");
  const send = UI.slice(UI.indexOf("async function send()"), UI.indexOf("const items ="));
  assert.match(send, /withJustSaved\(/, "the saved one is shown at once");
  assert.match(send, /invalidateQueries\(\{ queryKey: waitingAdjustmentsKey\(driverId\) \}\)/, "then confirmed from the server");
});

test("D: 409 duplicate_adjustment says clearly that the same adjustment is already waiting (en/sv/fr)", async () => {
  const refused = new ApiError(409, "Conflict", { code: "conflict", reason: "duplicate_adjustment" });
  const en = errorText(refused);
  assert.match(en, /already saved/);
  assert.notEqual(en, "Conflict");
  const { sv } = await import("../i18n/sv.ts");
  const { fr } = await import("../i18n/fr.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("sv");
    const svText = errorText(refused);
    setLanguage("fr");
    const frText = errorText(refused);
    assert.notEqual(svText, en);
    assert.notEqual(frText, en);
    assert.notEqual(svText, frText);
  } finally {
    setLanguage("en");
  }
});
