import assert from "node:assert/strict";
import test from "node:test";
import { toolRefusal } from "./dispatchTools.ts";
import { errorText } from "./format.ts";
import { clashNotice, refreshedNotice } from "./sendNotices.ts";
import { ApiError } from "../api/httpClient.ts";

/**
 * Rule 0 part of server e36f27a2 (ANSWERS 2026-12-24 00:54, L YES): the server refuses an admin's hand-made offer
 * with 409 reservation_clash, and lists a Radar group driver it skipped with that reason. The panel words both in
 * en/sv/fr by the reason, never the server's English sentence ("<first name> has a booked ride that clashes …").
 */
test("a single assign refused with reservation_clash: its own line, in en / sv / fr", async () => {
  const { registerDictionary, setLanguage, trSentences } = await import("../i18n/core.ts");
  const { fr } = await import("../i18n/fr.ts");
  const { sv } = await import("../i18n/sv.ts");
  registerDictionary("fr", fr);
  registerDictionary("sv", sv);
  const english = toolRefusal({ status: 409, code: "conflict", reason: "reservation_clash" });
  assert.equal(english, "The driver has a booked ride that clashes with this ride.");
  const apiError = new ApiError(409, "Anna has a booked ride that clashes with this ride.", { code: "conflict", reason: "reservation_clash" });
  assert.equal(errorText(apiError), english, "the other error path, never the server's sentence with the name");
  try {
    setLanguage("sv");
    assert.equal(trSentences(english!), "Föraren har en bokad resa som krockar med den här resan.");
    assert.equal(clashNotice(2), "2 förare har en bokad resa som krockar med den här resan.");
    setLanguage("fr");
    assert.equal(trSentences(english!), "Le chauffeur a une course programmée qui chevauche celle-ci.");
    assert.equal(clashNotice(1), "1 chauffeur a une course programmée qui chevauche celle-ci.");
    assert.equal(clashNotice(3), "3 chauffeurs ont une course programmée qui chevauche celle-ci.");
  } finally {
    setLanguage("en");
  }
});

test("Radar skipped with reservation_clash: counted on its own line, not as offline / on a trip", () => {
  assert.equal(clashNotice(0), null);
  assert.equal(clashNotice(1), "1 driver has a booked ride that clashes with this ride.");
  assert.equal(clashNotice(2), "2 drivers have a booked ride that clashes with this ride.");
  assert.equal(refreshedNotice(0, 1, false, 0), null, "the generic offline line is not used for them");
});
