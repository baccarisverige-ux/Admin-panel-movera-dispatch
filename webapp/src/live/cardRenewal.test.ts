import assert from "node:assert/strict";
import test from "node:test";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { cardRenewalLine, cardRenewalOf } from "./cardRenewal.ts";

// Owner decision 122 (row L-REHOLD-SILENT, contract 0.18.252 TripProjection.cardRenewal; words: leading 03:23).
test("decision 122: cardRenewal is read only when it is whole; anything else is no line", () => {
  assert.deepEqual(cardRenewalOf({ state: "refused", payInCarAt: "2026-12-24T08:00:00Z" }), { state: "refused", payInCarAt: "2026-12-24T08:00:00Z" });
  assert.equal(cardRenewalOf(undefined), null);
  assert.equal(cardRenewalOf({ state: "something_new", payInCarAt: "2026-12-24T08:00:00Z" }), null);
  assert.equal(cardRenewalOf({ state: "refused" }), null);
});

test("decision 122: the words in en / sv / fr; confirm_needed has its own words (Q36)", () => {
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const at = "09:00";
  try {
    assert.equal(cardRenewalLine({ state: "refused", payInCarAt: "x" }, at), "Card refused, the rider can choose another until 09:00");
    assert.equal(cardRenewalLine({ state: "confirm_needed", payInCarAt: "x" }, at), "The bank wants the rider to confirm the card by 09:00");
    assert.equal(cardRenewalLine({ state: "moved_to_pay_in_car", payInCarAt: "x" }, at), "Now pay in the car");
    setLanguage("sv");
    assert.equal(cardRenewalLine({ state: "refused", payInCarAt: "x" }, at), "Kortet nekades, resenären kan välja ett annat till 09:00");
    assert.equal(cardRenewalLine({ state: "moved_to_pay_in_car", payInCarAt: "x" }, at), "Betalas nu i bilen");
    assert.equal(cardRenewalLine({ state: "confirm_needed", payInCarAt: "x" }, at), "Banken vill att resenären bekräftar kortet före 09:00");
    setLanguage("fr");
    assert.equal(cardRenewalLine({ state: "refused", payInCarAt: "x" }, at), "Carte refusée, le passager peut en choisir une autre jusqu’à 09:00");
    assert.equal(cardRenewalLine({ state: "confirm_needed", payInCarAt: "x" }, at), "La banque demande au passager de confirmer la carte avant 09:00");
    assert.equal(cardRenewalLine({ state: "moved_to_pay_in_car", payInCarAt: "x" }, at), "Désormais payé à bord");
  } finally {
    setLanguage("en");
  }
});
