import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../../api/httpClient.ts";
import { registerDictionary } from "../../i18n/core.ts";
import { fr } from "../../i18n/fr.ts";
import { setLanguage } from "../../i18n/index.ts";
import { sv } from "../../i18n/sv.ts";
import { AI_LIMITS, aiIssue, aiRefusal, draftOf, missingText, saveBody, type SupportAiSettings } from "./aiSettings.ts";

/** Contract v0.18.323 (contract.json#supportDesk.aiFirst.settings, .limits): the page's rules for the AI's settings. */
const START: SupportAiSettings = { rev: 0, countries: { SE: false, FR: false, TN: false }, model: null, limits: null, ready: false, missing: ["key", "danger_words", "model", "limits"], models: ["model-a", "model-b"], testers: [] };
const LIMITS = { answersPerTicket: 6, answersPerPersonDay: 20, usdPerDay: 1.5, usdPerMonth: 30, maxMessageChars: 900, answerSeconds: 15, pauseAfterErrors: 4, pauseMinutes: 12 };
const typed = (limits: Partial<Record<keyof typeof LIMITS, string>>) => ({ ...draftOf({ ...START, limits: LIMITS }), limits: { ...draftOf({ ...START, limits: LIMITS }).limits, ...limits } });

test("at the start everything is off and empty: no number and no model is filled in", () => {
  const draft = draftOf(START);
  assert.deepEqual(draft.countries, { SE: false, FR: false, TN: false });
  assert.equal(draft.model, "");
  assert.deepEqual(Object.values(draft.limits), ["", "", "", "", "", "", "", ""]);
  assert.equal(aiIssue(draft), null);
  assert.deepEqual(saveBody(draft), { expectedRev: 0, countries: { SE: false, FR: false, TN: false }, model: null, limits: null });
});

test("the eight limits of the contract, sent as numbers; a comma is a decimal point in the money", () => {
  assert.deepEqual(AI_LIMITS.map((limit) => limit.key), Object.keys(LIMITS));
  assert.deepEqual(saveBody(typed({})).limits, LIMITS);
  assert.equal(saveBody(typed({ usdPerDay: " 2,25 " })).limits?.usdPerDay, 2.25);
  assert.equal(saveBody({ ...draftOf(START), model: "model-b" }).model, "model-b");
});

test("a limit outside the contract's range, a part of a number and a half-filled list are said, and never sent as 0", () => {
  for (const { key, max, whole } of AI_LIMITS) {
    for (const wrong of ["0", "-1", String(max + 1), "abc", "1e1", ...(whole ? ["1.5"] : [])]) assert.ok(aiIssue(typed({ [key]: wrong })), `${key} ${wrong}`);
    if (key !== "usdPerDay") assert.equal(aiIssue(typed({ [key]: String(max) })), null, `${key} ${max}`);
  }
  assert.ok(aiIssue(typed({ pauseMinutes: "" })), "seven of eight");
  assert.ok(aiIssue(typed({ usdPerDay: "31" })), "a day is not more than a month");
  assert.equal(aiIssue(typed({ usdPerDay: "30" })), null);
});

test("what is missing, in words, in every language; a new word of the server is not hidden", () => {
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      const text = missingText(START.missing);
      assert.ok(text && !/danger_words|\bkey\b.*_|undefined/.test(text), `${language}: ${text}`);
      assert.equal(new Set(["key", "danger_words", "model", "limits"].map((part) => missingText([part]))).size, 4, language);
    }
    setLanguage("en");
    assert.equal(missingText([]), null);
    assert.match(missingText(["something_new"]) ?? "", /something_new/);
  } finally {
    setLanguage("en");
  }
});

test("a refused save: what is missing in words, somebody else's save with the page's own sentence, the rest as it came", () => {
  const refuse = (reason: string, details: string[] = []) => new ApiError(409, "English of the server.", { code: "invalid_transition", reason, details, serverMessage: true });
  assert.equal((aiRefusal(refuse("ai_not_ready", ["key", "limits"])) as Error).message, missingText(["key", "limits"]));
  assert.match((aiRefusal(new ApiError(409, "x", { code: "version_mismatch" })) as Error).message, /^Somebody else saved first\. Your changes are still here\./);
  const other = new ApiError(500, "x");
  assert.equal(aiRefusal(other), other);
});

test("a text that can mean two numbers is asked again with the sentence of its kind; a saved number never is", () => {
  for (const { key, whole } of AI_LIMITS) for (const wrong of ["1,000", "1.000", "10 000", "1,500"]) assert.match(aiIssue(typed({ [key]: wrong })) ?? "", whole ? /: A whole number from 1 to \d+\.$/ : /: The amount must be above 0\.$/, `${key} ${wrong}`);
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    for (const [language, sentence] of [["sv", "Beloppet måste vara över 0."], ["fr", "Le montant doit être supérieur à 0."]] as const) {
      setLanguage(language);
      for (const key of ["usdPerDay", "usdPerMonth"]) for (const wrong of ["1,500", "10 000", "abc"]) assert.ok(aiIssue(typed({ [key]: wrong }))?.endsWith(sentence), `${language} ${key} ${wrong}`);
    }
  } finally {
    setLanguage("en");
  }
  const limits = { ...LIMITS, usdPerDay: 1.125, answerSeconds: 7.5 };
  const draft = draftOf({ ...START, limits });
  assert.equal(aiIssue({ ...draft, limits: { ...draft.limits, usdPerMonth: "31" } }, limits), null);
  assert.deepEqual(saveBody({ ...draft, limits: { ...draft.limits, usdPerMonth: "31" } }, limits).limits, { ...limits, usdPerMonth: 31 });
});
