import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * contract.json#chat.window, v0.18.231: a ride's chat is closed for support too when no driver is on the ride any more
 * (409 invalid_transition, reason chat_closed). e2e/live-ride-chat-closed.spec.ts proves where the words show.
 */
test("a closed ride chat has one true sentence in en, sv and fr, and none says that support can still answer", () => {
  const key = "This ride's chat is closed. Answer in the support conversation.";
  assert.equal((en as Record<string, string>)[key], key);
  assert.equal((sv as Record<string, string>)[key], "Resans chatt är stängd. Svara i supportärendet.");
  assert.equal((fr as Record<string, string>)[key], "Le chat de cette course est fermé. Répondez dans la conversation d'assistance.");
  for (const dictionary of [en, sv, fr]) assert.equal(Object.keys(dictionary).some((text) => text.includes("Support can still answer")), false);
});
