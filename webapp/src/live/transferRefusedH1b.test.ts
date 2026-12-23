import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { errorText } from "./format.ts";
import * as refused from "./transferRefused.ts";

/**
 * Fable H1 re-check, admin part (contract.json#cardPayments.transferRefused + errorTexts, movera-contracts 517952e):
 * closing a refused transfer can answer 409 conflict card_job_running (nothing closed; try again in a minute). The admin
 * shows the contract's texts (card_job_running, reason_required, paid_by_card_transfer) in en/sv/fr, keeps the typed
 * reason after card_job_running, says under the field that the FULL amount counts as paid (older cash commission is not
 * netted), and stops asking for the reason once the payout is paid (the alert is closed and re-read).
 */
type Texts = Record<"en" | "sv" | "fr", string>;
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { cardPayments: { transferRefused: string; errorTexts: Record<string, Texts> } };
const TEXTS = CONTRACT.cardPayments.errorTexts;
const PAYOUTS_UI = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
const HELP: Texts = {
  en: "Marked paid by hand, the full payout amount counts as paid: older cash commission the driver owes is not taken from it as the card transfer would.",
  sv: "Markerad som betald för hand räknas hela utbetalningen som betald: äldre kontantprovision som föraren är skyldig dras inte av som kortöverföringen skulle göra.",
  fr: "Marqué payé à la main, le montant entier du versement compte comme payé\u00a0: l'ancienne commission en espèces due par le chauffeur n'en est pas déduite comme le ferait le virement par carte.",
};
const jobRunning = () => new ApiError(409, "Server English: card job running", { code: "conflict", reason: "card_job_running" });
const reasonRequired = () => new ApiError(400, "Server English: reason required", { code: "invalid_request", reason: "reason_required" });
const byCard = () => new ApiError(409, "Server English: paid by card", { code: "invalid_transition", reason: "paid_by_card_transfer" });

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

test("H1b contract: card_job_running and the full-amount rule are in the copied contract", () => {
  assert.ok(TEXTS["card_job_running"], "errorTexts.card_job_running");
  assert.ok(TEXTS["reason_required"], "errorTexts.reason_required");
  assert.match(CONTRACT.cardPayments.transferRefused, /409 conflict reason card_job_running/);
  assert.match(CONTRACT.cardPayments.transferRefused, /pays its full amount/);
});

test("H1b: card_job_running, reason_required and paid_by_card_transfer read as the contract's errorTexts (en/sv/fr)", () => {
  inLanguages((lang) => {
    assert.equal(refused.markPaidErrorText(jobRunning()), TEXTS["card_job_running"]![lang], `${lang} card_job_running`);
    assert.equal(errorText(jobRunning()), TEXTS["card_job_running"]![lang], `${lang} errorText card_job_running`);
    assert.equal(refused.markPaidErrorText(reasonRequired()), TEXTS["reason_required"]![lang], `${lang} reason_required`);
    assert.equal(refused.markPaidErrorText(byCard()), TEXTS["paid_by_card_transfer"]![lang], `${lang} paid_by_card_transfer`);
    assert.equal(errorText(byCard()), TEXTS["paid_by_card_transfer"]![lang], `${lang} errorText paid_by_card_transfer`);
  });
});

test("H1b: the help under the reason field says the full amount counts as paid (en/sv/fr)", () => {
  const key = (refused as unknown as { PAID_REASON_HELP?: Parameters<typeof tr>[0] }).PAID_REASON_HELP;
  assert.ok(key, "PAID_REASON_HELP is exported");
  inLanguages((lang) => assert.equal(tr(key), HELP[lang], lang));
  assert.ok(PAYOUTS_UI.includes("tr(PAID_REASON_HELP)"), "shown under the reason field");
});

type State = { reasonAsked: ReadonlySet<string>; reason: string };
type Outcome = (state: State, payoutId: string, result: { ok: true } | { ok: false; error: unknown }) => State;

test("H1b: card_job_running keeps the typed reason (press again); reason_required asks; success forgets the ask and the text", () => {
  const after = (refused as unknown as { markPaidOutcome?: Outcome }).markPaidOutcome;
  assert.ok(after, "markPaidOutcome is exported");
  const typed: State = { reasonAsked: new Set(["PY1"]), reason: "Paid by Swish 15 Dec" };
  const busy = after(typed, "PY1", { ok: false, error: jobRunning() });
  assert.equal(busy.reason, "Paid by Swish 15 Dec", "the typed reason stays");
  assert.ok(busy.reasonAsked.has("PY1"), "the field stays");
  const asked = after({ reasonAsked: new Set(), reason: "" }, "PY2", { ok: false, error: reasonRequired() });
  assert.ok(asked.reasonAsked.has("PY2"));
  const done = after(typed, "PY1", { ok: true });
  assert.equal(done.reason, "");
  assert.equal(done.reasonAsked.has("PY1"), false, "a closed transfer is not asked again");
  const other = after(typed, "PY1", { ok: false, error: byCard() });
  assert.equal(other.reason, "Paid by Swish 15 Dec", "any refusal keeps the text");
});

test("H1b: no reason is asked for a paid payout, even while a stale alert or an old 400 is remembered", () => {
  const needs = (refused as unknown as { needsReasonFor?: (payout: { payoutId: string; status: string } | undefined, asked: ReadonlySet<string>, refusedIds: ReadonlySet<string>) => boolean }).needsReasonFor;
  assert.ok(needs, "needsReasonFor is exported");
  const ids = new Set(["PY1"]);
  assert.equal(needs({ payoutId: "PY1", status: "pending" }, new Set(), ids), true);
  assert.equal(needs({ payoutId: "PY1", status: "pending" }, ids, new Set()), true);
  assert.equal(needs({ payoutId: "PY1", status: "paid" }, ids, ids), false);
  assert.equal(needs({ payoutId: "PY2", status: "pending" }, ids, ids), false);
  assert.equal(needs(undefined, ids, ids), false);
});

test("H1b wiring: LivePayouts uses markPaidOutcome and needsReasonFor and re-reads the card alerts after Mark as paid", () => {
  assert.ok(PAYOUTS_UI.includes("markPaidOutcome("), "outcome");
  assert.ok(PAYOUTS_UI.includes("needsReasonFor(selected, reasonAsked, refusedIds, fleet !== null)"), "needs reason");
  assert.ok(PAYOUTS_UI.includes("await queryClient.invalidateQueries({ queryKey: CARD_MONEY_KEY })"), "re-read of the open card alerts");
});
