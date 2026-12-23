import { test } from "node:test";
import assert from "node:assert/strict";
import { REFUSAL_WORDS } from "./refusalWords.ts";
import { CARD_REFUND_WORDS } from "./cardRefunds.ts";

// Leading 09:41 + 09:49 (L-REFUND-GIVEN-BY-HAND, contract 0.18.254 cardRefundFailedAdmin.givenBack, server #487 eb4f1dfd).
test("given back: the owner's button words, the WHOLE-refund line and the settled refusal in our words", () => {
  assert.equal(CARD_REFUND_WORDS.givenBack, "It is given back");
  assert.match(CARD_REFUND_WORDS.givenBackWhole, /^Only for the whole refund of \{0\}.*There is no part amount\.$/);
  assert.equal(REFUSAL_WORDS.card_refund_failure_settled, "This refund is already settled.");
  assert.equal(REFUSAL_WORDS.card_refund_failure_not_found, "This refund was not found.");
});
