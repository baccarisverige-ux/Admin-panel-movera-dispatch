import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DISPATCH_ZONE_INFO } from "../ui/settingInfo/dispatchZone.ts";

/**
 * Fable research M1, admin part (help text only; contract.json#cardPayments.holdShown, movera-contracts 6e0dfb40): the
 * rider app shows the amount held on the card (price + this %) above the confirm button, on an added stop and on a
 * switch, before the rider confirms. The Dispatch "Hold extra %" help says so, so the admin knows the % is visible.
 */
const ROOT = new URL("../../../", import.meta.url);
const CONTRACT = JSON.parse(readFileSync(new URL("contracts/contract.json", ROOT), "utf8")) as { cardPayments: { holdShown: string; holdShownTexts: Record<"en" | "sv" | "fr", string> } };

test("the contract copy has the hold-shown texts the rider app shows", () => {
  assert.match(CONTRACT.cardPayments.holdShown, /cardHold/);
  assert.equal(CONTRACT.cardPayments.holdShownTexts.en, "We reserve {amount} on your card. You pay only the final price.");
});

test("the Hold extra % help says the rider sees the held amount before confirming", () => {
  const info = DISPATCH_ZONE_INFO["dispatch.cardPayments.holdPercent"];
  assert.ok(info, "help entry exists");
  const text = JSON.stringify(info);
  assert.match(text, /rider sees the amount held on the card before confirming/);
  assert.match(text, /added stop/);
});
