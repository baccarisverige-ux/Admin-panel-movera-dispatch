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
