import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, apiFetch } from "../api/httpClient.ts";
import { registerDictionary, setLanguage } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { errorText } from "./format.ts";
import { REFUSAL_WORDS } from "./refusalWords.ts";

// L-ADMIN-ENGLISH-REFUSAL: a refusal without its own text was shown as the server's English sentence in Swedish and French.
registerDictionary("sv", sv);
registerDictionary("fr", fr);
const ENGLISH = "The server's own English sentence.";
/** A refusal as it really arrives: through the HTTP client. */
async function refusal(status: number, code: string, reason?: string): Promise<unknown> {
  const answer = { ok: false, status, headers: { get: () => null }, json: async () => ({ code, message: ENGLISH, requestId: "req_7", retryable: false, ...(reason ? { reason } : {}) }) };
  return apiFetch("https://api.test", "/x", {}, async () => answer as never).then(() => assert.fail("no refusal"), (error: unknown) => error);
}

test.afterEach(() => setLanguage("en"));

test("every refusal with words has them in all three languages, never the server's sentence", async () => {
  for (const reason of Object.keys(REFUSAL_WORDS)) {
    const error = await refusal(reason === "raise_off" || reason === "permission_missing" ? 403 : 409, "conflict", reason);
    const seen = (["en", "sv", "fr"] as const).map((language) => { setLanguage(language); return errorText(error); });
    assert.equal(new Set(seen).size, 3, `${reason}: ${seen.join(" | ")}`);
    assert.ok(!seen.includes(ENGLISH), reason);
  }
});

test("a closed chat and a closed safety case say so", async () => {
  setLanguage("sv");
  assert.equal(errorText(await refusal(409, "invalid_transition", "chat_closed")), "Chatten är stängd.");
  assert.match(errorText(await refusal(409, "invalid_transition", "incident_closed")), /^Säkerhetsärendet är stängt\./);
});

test("a refusal nobody has words for: a sentence in the panel's language, then the server's own, with the request id; English keeps the server's", async () => {
  for (const [status, code] of [[400, "invalid_request"], [404, "not_found"], [409, "conflict"], [409, "invalid_transition"], [500, "internal"], [503, "unavailable"], [426, "upgrade_required"]] as const) {
    const error = await refusal(status, code, "brand_new_reason");
    const seen: string[] = [];
    for (const language of ["sv", "fr"] as const) {
      setLanguage(language);
      const text = errorText(error);
      seen.push(text);
      assert.ok(!text.startsWith(ENGLISH), `${language} ${code}: the panel's own sentence first: ${text}`);
      assert.ok(text.includes(`"${ENGLISH}"`), `${language} ${code}: the server's fact stays readable: ${text}`);
      assert.ok(!text.includes("brand_new_reason"), "a code is never shown");
      assert.match(text, /req_7/);
    }
    assert.notEqual(seen[0], seen[1], code);
    setLanguage("en");
    assert.ok(errorText(error).startsWith(ENGLISH), "English: the server's sentence says more");
  }
});

test("the panel's own translated message stays as it is", () => {
  setLanguage("sv");
  assert.equal(errorText(new ApiError(400, "Skriv en orsak.", { code: "invalid_request", requestId: "req_8" })), "Skriv en orsak.");
});

// B10 (Rules plan/second-account/ANSWERS-B.md 18:55): three refusals showed the server's English sentence in every language.
test("B10 auto_message_invalid: one plain sentence in en / sv / fr, not the server's English", async () => {
  const error = await refusal(400, "invalid_request", "auto_message_invalid");
  const said = { en: "", sv: "", fr: "" };
  for (const language of ["en", "sv", "fr"] as const) { setLanguage(language); said[language] = errorText(error); }
  assert.equal(said.en, "An automatic message is not valid: it needs a text of 1 to 1000 characters in Swedish, French and English, and minutes (1 to 10080) only where they are asked for.");
  assert.equal(said.sv, "Ett automatiskt meddelande är inte giltigt: det behöver en text på 1 till 1000 tecken på svenska, franska och engelska, och minuter (1 till 10080) bara där de efterfrågas.");
  assert.equal(said.fr, "Un message automatique n'est pas valide\u00a0: il faut un texte de 1 à 1000 caractères en suédois, en français et en anglais, et des minutes (1 à 10080) seulement là où elles sont demandées.");
});

test("B10 Ride Check long stop: the box stops at 30 and the problem is in en / sv / fr", async () => {
  const { readFileSync } = await import("node:fs");
  const { minutesIssue } = await import("../safety/rideCheckSettings.ts");
  const { trx } = await import("../i18n/core.ts");
  assert.equal(minutesIssue(30), null);
  assert.equal(minutesIssue(1), null);
  for (const bad of [0, 31, Number.NaN]) assert.equal(minutesIssue(bad), "Unexpected long stop must be 1 to 30 minutes.");
  setLanguage("sv");
  assert.equal(trx(minutesIssue(31)), "Oväntat långt stopp måste vara 1 till 30 minuter.");
  setLanguage("fr");
  assert.equal(trx(minutesIssue(31)), "L'arrêt long inattendu doit être de 1 à 30 minutes.");
  const card = readFileSync(new URL("../safety/RideCheckSettingsCard.tsx", import.meta.url), "utf8");
  assert.match(card, /value=\{shown\.longStopMinutes\} unit="min" min=\{1\} max=\{30\}/);
  assert.match(card, /issues\.map\(\(issue\) => trx\(issue\)\)\.join\(" "\)/, "the problem is shown in the panel's language");
});

test("B10 cleaning fee above the maximum refused by the server: the words of B5, in en / sv / fr", async () => {
  const { readFileSync } = await import("node:fs");
  const { cleaningFeeRefusal } = await import("./livePricingOps.ts");
  const error = await refusal(400, "invalid_request", "invalid_document");
  setLanguage("en");
  assert.equal(cleaningFeeRefusal(error, "FR-PC", 190), "Cleaning or damage fee can be at most 150 €.");
  assert.equal(cleaningFeeRefusal(error, "FR-PC", 150), null, "a fee at the maximum is not the reason");
  assert.equal(cleaningFeeRefusal(error, "FR-PC", 190, 190), null, "a high fee already live may stay: not the reason");
  assert.equal(cleaningFeeRefusal(error, "FR-PC", 200, 190), "Cleaning or damage fee can be at most 150 €.", "a changed high fee is");
  assert.equal(cleaningFeeRefusal(error, "FR-PC"), null, "nothing known about the fee: the old text stays");
  assert.equal(cleaningFeeRefusal(await refusal(409, "conflict", "version_conflict"), "FR-PC", 190), null);
  setLanguage("sv");
  assert.equal(cleaningFeeRefusal(error, "FR-PC", 190), "Avgift för städning eller skada får vara högst 150 €.");
  setLanguage("fr");
  assert.equal(cleaningFeeRefusal(error, "FR-PC", 190), "Frais de nettoyage ou de dégâts\u00a0: au plus 150 €.");
  const live = readFileSync(new URL("./liveSettings.ts", import.meta.url), "utf8");
  assert.ok(live.includes("explainCleaningFee(error, id, zoneBook(store, id).fees.cleaningFee, zoneBook(prior, id).fees.cleaningFee)"), "publish uses it");
  assert.ok(live.includes("explainCleaningFee(error, row.zoneId, restoredFee, liveFee)"), "restore uses it");
  const { explainCleaningFee } = await import("./livePricingOps.ts");
  setLanguage("sv");
  const explained = explainCleaningFee(error, "FR-PC", 190) as ApiError;
  assert.equal(errorText(explained), "Avgift för städning eller skada får vara högst 150 €.", "errorText keeps the words");
  assert.equal(explainCleaningFee(error, "FR-PC", 100), error);
});

// ANSWERS-B 21:43 (server train n3 9ac84bf0, F23): marking a failed card refund paid when the card got it after all
// is refused, 409 conflict card_refund_sent. One plain sentence in en / sv / fr, not the server's English.
// L-CARD-REFUND-SENT-UNTRUE (ANSWERS-B 23:43): the server gives the same refusal while Stripe still has the refund open
// (cardRefundOutcome.ts:126, :142), and it can still fail: so never "got it after all", only what is true.
test("card_refund_sent: the card has this refund or is still getting it, in en / sv / fr", async () => {
  const error = await refusal(409, "conflict", "card_refund_sent");
  const said = { en: "", sv: "", fr: "" };
  for (const language of ["en", "sv", "fr"] as const) { setLanguage(language); said[language] = errorText(error); }
  assert.equal(said.en, "The card has this refund or is still getting it. Do not pay it now. Check again later.");
  assert.equal(said.sv, "Kortet har fått återbetalningen eller är på väg att få den. Betala inte nu. Kontrollera igen senare.");
  assert.equal(said.fr, "La carte a reçu ce remboursement ou est en train de le recevoir. Ne payez pas maintenant. Vérifiez plus tard.");
});

// Contract v0.18.297 (approve after opening) and v0.18.296 (the zone terms switch is retired): the words are a proposal, shown to the owner before release.
test("a paper that was not opened, and the retired zone terms switch: plain words in en / sv / fr", async () => {
  const said = async (status: number, code: string, reason: string) => {
    const error = await refusal(status, code, reason);
    return (["en", "sv", "fr"] as const).map((language) => { setLanguage(language); return errorText(error); });
  };
  assert.deepEqual(await said(409, "conflict", "not_opened"), ["Open the file before you approve it.", "Öppna filen innan du godkänner den.", "Ouvrez le fichier avant de l'approuver."]);
  assert.deepEqual(await said(400, "invalid_request", "reaccept_retired"), [
    "Asking everyone to accept again is no longer done here. Do it per country in Content › Legal.",
    "Att be alla godkänna igen görs inte längre här. Gör det per land i Innehåll › Juridik.",
    "On ne demande plus ici à tout le monde d'accepter à nouveau. Faites-le par pays dans Contenu › Juridique.",
  ]);
});
