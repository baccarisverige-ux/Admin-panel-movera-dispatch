import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { approvalErrorText } from "../live/secondApproval.ts";
import { CARD_TWO_FACTOR_NOTE, cardTwoFactorNote } from "./cardTwoFactor.ts";

/**
 * v0.18.226 P1 step 8 (a) (contract.json#cardPayments.cardNeedsTwoFactor, Fable A7/A8): the card switch shows a note while
 * "Require two-step sign-in for every admin" is OFF (read-only GET /admin/security/two-factor), and both refusals are
 * shown in the admin's language with the contract's words.
 */
const CONTRACT = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as { cardPayments: { cardNeedsTwoFactor: { errorTexts: Record<string, Record<"en" | "sv" | "fr", string>> } } };
const E = CONTRACT.cardPayments.cardNeedsTwoFactor.errorTexts;

test("the note shows only while the switch is known OFF (unknown or ON: none)", () => {
  assert.equal(cardTwoFactorNote({ required: false }), CARD_TWO_FACTOR_NOTE);
  assert.equal(cardTwoFactorNote({ required: true }), null);
  assert.equal(cardTwoFactorNote(null), null);
  assert.match(CARD_TWO_FACTOR_NOTE, /Require two-step sign-in for every admin/);
  assert.ok(sv[CARD_TWO_FACTOR_NOTE as keyof typeof sv]?.includes("Kräv tvåstegsinloggning för alla administratörer"));
  assert.ok(fr[CARD_TWO_FACTOR_NOTE as keyof typeof fr]?.includes("Exiger la connexion en deux étapes pour tous les administrateurs"));
});

test("both refusals use the contract's words; sv and fr dictionaries hold the contract's sv and fr", () => {
  for (const reason of ["card_needs_two_factor", "two_factor_needed_for_card"] as const) {
    const text = approvalErrorText(new ApiError(reason === "card_needs_two_factor" ? 400 : 409, "x", { code: reason === "card_needs_two_factor" ? "invalid_request" : "conflict", reason, retryable: false }));
    assert.equal(text, E[reason]!.en, reason);
    assert.equal(sv[E[reason]!.en as keyof typeof sv], E[reason]!.sv, `${reason} sv`);
    assert.equal(fr[E[reason]!.en as keyof typeof fr], E[reason]!.fr, `${reason} fr`);
  }
});

test("the card switch mounts the note", () => {
  assert.match(readFileSync(new URL("./CardPaymentsCard.tsx", import.meta.url), "utf8"), /data-testid="card-two-factor-note"/);
});
