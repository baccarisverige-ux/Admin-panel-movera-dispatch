import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { errorText } from "./format.ts";

/**
 * Fable security H1, admin part (contract.json#cardPayments.transferRefused, openapi PayoutPaidCommand.reason): a driver
 * Connect transfer Stripe refused keeps the payout pending and raises a card alert transfer_refused:card_payout:<payoutId>
 * (or transfer_refused:card_hold_release:<payoutId>:<tripId>). POST /admin/payouts/{payoutId}/paid closes it only with
 * reason (5-500 characters, how it was paid); without reason → 400 invalid_request reason_required; a payout not refused
 * stays 409 paid_by_card_transfer. The admin: the normal Mark as paid sends {} as before; a refused payout (server said
 * reason_required, or its open transfer_refused alert is known) shows a required reason field and sends { reason }.
 */
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { cardPayments: Record<string, string> };
const OPENAPI = readFileSync(new URL("contracts/openapi.yaml", ROOT), "utf8");
const HELPER = new URL("./transferRefused.ts", import.meta.url);
const PAYOUTS_UI = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
const CARD_UI = readFileSync(new URL("./LiveCardMoney.tsx", import.meta.url), "utf8");

type Alert = { alertKey: string; zoneId: string | null; tripId: string | null; driverId: string | null; title: string; detail: string | null; createdAt: string; closedAt: string | null };
type Helper = {
  PAID_REASON_MIN: number;
  PAID_REASON_MAX: number;
  transferRefusedOf: (alertKey: unknown) => { payoutId: string; tripId: string | null } | null;
  refusedPayoutIds: (alerts: unknown) => Set<string>;
  paidReasonIssue: (text: string) => string | null;
  needsPaidReason: (error: unknown) => boolean;
  postPayoutPaid: (client: { post: (path: string, body: unknown) => Promise<unknown> }, payoutId: string, reason?: string | null) => Promise<unknown>;
  markPaidErrorText: (error: unknown) => string;
  cardAlertTitle: (alert: Alert) => string;
  PAID_REASON_LABEL: Parameters<typeof tr>[0];
};
async function helper(): Promise<Helper> {
  assert.ok(existsSync(HELPER), "src/live/transferRefused.ts (the refused transfer helpers) exists");
  return (await import(HELPER.href)) as Helper;
}
function inLanguages(check: (lang: "en" | "sv" | "fr") => void) {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const lang of ["en", "sv", "fr"] as const) {
      setLanguage(lang);
      check(lang);
    }
  } finally {
    setLanguage("en");
  }
}
const alert = (alertKey: string, closedAt: string | null = null): Alert => ({ alertKey, zoneId: "Z001", tripId: null, driverId: "D1", title: "Transfer refused", detail: "account_closed", createdAt: "2026-12-15T09:00:00Z", closedAt });

test("H1 contract: transferRefused + PayoutPaidCommand.reason (5-500) are in the copied contract", () => {
  const text = CONTRACT.cardPayments["transferRefused"];
  assert.ok(text, "contract.json#cardPayments.transferRefused");
  for (const needle of ["reason_required", "paid_by_card_transfer", "5-500", "/admin/payouts/{payoutId}/paid"]) assert.ok(text.includes(needle), needle);
  const command = OPENAPI.slice(OPENAPI.indexOf("    PayoutPaidCommand:"), OPENAPI.indexOf("    RiskSignal:"));
  assert.match(command, /reason:\n\s+type: string\n\s+minLength: 5\n\s+maxLength: 500/);
});

test("H1: the alert key names the payout (card_payout and card_hold_release); other and odd keys give null", async () => {
  const { transferRefusedOf, refusedPayoutIds } = await helper();
  assert.deepEqual(transferRefusedOf("transfer_refused:card_payout:PY7"), { payoutId: "PY7", tripId: null });
  assert.deepEqual(transferRefusedOf("transfer_refused:card_hold_release:PY8:T2001"), { payoutId: "PY8", tripId: "T2001" });
  for (const other of ["refund_failed:trp_1/re 1", "transfer_refused:", "transfer_refused:card_payout:", "transfer_refused:other:PY1", "", null, undefined, 7, {}]) {
    assert.equal(transferRefusedOf(other), null, `not refused: ${JSON.stringify(other)}`);
  }
  const ids = refusedPayoutIds([alert("transfer_refused:card_payout:PY1"), alert("transfer_refused:card_hold_release:PY2:T1"), alert("transfer_refused:card_payout:PY3", "2026-12-15T10:00:00Z"), alert("refund_failed:T9")]);
  assert.deepEqual([...ids].sort(), ["PY1", "PY2"], "only open transfer_refused alerts");
  assert.deepEqual([...refusedPayoutIds(null)], []);
  assert.deepEqual([...refusedPayoutIds([null, 3, { alertKey: 5 }])], []);
});

test("H1: the reason is 5 to 500 characters (trimmed)", async () => {
  const { PAID_REASON_MIN, PAID_REASON_MAX, paidReasonIssue } = await helper();
  assert.equal(PAID_REASON_MIN, 5);
  assert.equal(PAID_REASON_MAX, 500);
  assert.ok(paidReasonIssue(""));
  assert.ok(paidReasonIssue("  abcd   "));
  assert.equal(paidReasonIssue("Swish"), null);
  assert.equal(paidReasonIssue("x".repeat(500)), null);
  assert.ok(paidReasonIssue("x".repeat(501)));
});

test("H1: Mark as paid sends {} without a reason (as before) and { reason } (trimmed) for a refused transfer", async () => {
  const { postPayoutPaid } = await helper();
  const calls: { path: string; body: unknown }[] = [];
  const client = { post: async (path: string, body: unknown) => { calls.push({ path, body }); return {}; } };
  await postPayoutPaid(client, "PY 1");
  await postPayoutPaid(client, "PY2", null);
  await postPayoutPaid(client, "PY3", "  Paid by bank transfer 15 Dec  ");
  assert.deepEqual(calls, [
    { path: "/admin/payouts/PY%201/paid", body: {} },
    { path: "/admin/payouts/PY2/paid", body: {} },
    { path: "/admin/payouts/PY3/paid", body: { reason: "Paid by bank transfer 15 Dec" } },
  ]);
});

test("H1: 400 reason_required asks for the reason; 409 paid_by_card_transfer does not", async () => {
  const { needsPaidReason } = await helper();
  assert.equal(needsPaidReason(new ApiError(400, "reason required", { code: "invalid_request", reason: "reason_required" })), true);
  assert.equal(needsPaidReason(new ApiError(409, "paid by card", { code: "invalid_transition", reason: "paid_by_card_transfer" })), false);
  assert.equal(needsPaidReason(new ApiError(400, "bad", { code: "invalid_request" })), false);
  assert.equal(needsPaidReason(new Error("x")), false);
  assert.equal(needsPaidReason(null), false);
});

test("H1: the field label and the server's two refusals read in the admin's language (en/sv/fr)", async () => {
  const { PAID_REASON_LABEL, markPaidErrorText } = await helper();
  const refused = new ApiError(400, "Server English: reason required", { code: "invalid_request", reason: "reason_required" });
  const byCard = new ApiError(409, "Server English: paid by card transfer", { code: "invalid_transition", reason: "paid_by_card_transfer" });
  const label = { en: "Why mark it paid? (how it was paid)", sv: "Varför markeras den som betald? (hur den betalades)", fr: "Pourquoi la marquer payée ? (comment elle a été payée)" };
  const seen: Record<string, string[]> = {};
  inLanguages((lang) => {
    assert.equal(tr(PAID_REASON_LABEL), label[lang]);
    const texts = [markPaidErrorText(refused), markPaidErrorText(byCard), errorText(byCard)];
    for (const text of texts) assert.ok(!text.startsWith("Server English"), `${lang}: ${text}`);
    assert.equal(texts[1], texts[2], "errorText knows paid_by_card_transfer too");
    seen[lang] = texts;
  });
  assert.notEqual(seen["en"]![0], seen["sv"]![0]);
  assert.notEqual(seen["en"]![0], seen["fr"]![0]);
  assert.notEqual(seen["en"]![1], seen["sv"]![1]);
  assert.notEqual(seen["en"]![1], seen["fr"]![1]);
});

test("H1: a transfer_refused card alert reads clearly and names the payout; other alerts keep the server's title", async () => {
  const { cardAlertTitle } = await helper();
  inLanguages(() => {
    const payout = cardAlertTitle(alert("transfer_refused:card_payout:PY7"));
    assert.ok(payout.includes("PY7"), payout);
    assert.notEqual(payout, "Transfer refused");
    const hold = cardAlertTitle(alert("transfer_refused:card_hold_release:PY8:T2001"));
    assert.ok(hold.includes("PY8") && hold.includes("T2001"), hold);
  });
  assert.equal(cardAlertTitle({ ...alert("new_kind:T1"), title: "Card refund refused" }), "Card refund refused");
});

test("H1 wiring: LivePayouts posts through postPayoutPaid with the reason field; LiveCardMoney uses cardAlertTitle and links the payout", () => {
  assert.ok(PAYOUTS_UI.includes("postPayoutPaid(client, payoutId, needsReason ? paidReason : null)"), "Mark as paid goes through postPayoutPaid");
  assert.ok(!PAYOUTS_UI.includes("client.post(`/admin/payouts/${encodeURIComponent(selected.payoutId)}/paid`, {})"), "no second path that drops the reason");
  assert.ok(PAYOUTS_UI.includes("tr(PAID_REASON_LABEL)"), "the reason field label");
  assert.ok(PAYOUTS_UI.includes("maxLength={PAID_REASON_MAX}"), "max 500 on the field");
  assert.ok(PAYOUTS_UI.includes("markPaidOutcome("), "400 reason_required opens the field (markPaidOutcome, tested in transferRefusedH1b.test.ts)");
  assert.ok(PAYOUTS_UI.includes("refusedPayoutIds("), "a known transfer_refused alert opens the field");
  assert.ok(CARD_UI.includes("cardAlertTitle(a)"), "card alert title");
  assert.ok(CARD_UI.includes("/payouts?payout="), "links the payout");
});

test("a payout Stripe has no transfer for: the refusal asks how it was paid and does not say that Stripe refused (en/sv/fr)", async () => {
  const { markPaidErrorText } = await helper();
  const notSent = new ApiError(400, "Server English", { code: "invalid_request", reason: "reason_required", details: ["not_sent"] });
  const refused = new ApiError(400, "Server English", { code: "invalid_request", reason: "reason_required" });
  const seen: string[] = [];
  inLanguages(() => {
    assert.notEqual(markPaidErrorText(notSent), markPaidErrorText(refused));
    seen.push(markPaidErrorText(notSent));
  });
  assert.equal(seen[0], "Stripe has no transfer for this payout. Write how it was paid to mark it paid.");
  assert.equal(new Set(seen).size, 3);
});
