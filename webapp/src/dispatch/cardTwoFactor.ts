/**
 * v0.18.226 P1 step 8 (a) (contract.json#cardPayments.cardNeedsTwoFactor, Fable A8): card payments are published ON only
 * while "Require two-step sign-in for every admin" is ON. The card switch shows this note while it is known to be OFF
 * (read-only GET /admin/security/two-factor); unknown (demo, not read yet) = no note, the server still refuses.
 */
export const CARD_TWO_FACTOR_NOTE = "Card payments need \"Require two-step sign-in for every admin\" (now off). Publishing with card on is refused until it is on.";
export const CARD_TWO_FACTOR_LINK = "Open Team › Two-step sign-in";

export function cardTwoFactorNote(setting: { required: boolean } | null | undefined): string | null {
  return setting && setting.required === false ? CARD_TWO_FACTOR_NOTE : null;
}
