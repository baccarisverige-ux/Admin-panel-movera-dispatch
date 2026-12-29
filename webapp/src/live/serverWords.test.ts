import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { alertsFromServer, type FoundAlert } from "../alerts/engine.ts";
import { ApiError } from "../api/httpClient.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { CARD_ALERT_WORDS, cardAlertWords } from "./cardAlertWords.ts";
import { errorText } from "./format.ts";
import { cardAlertTitle, markPaidErrorText } from "./transferRefused.ts";

/**
 * Rule 0 (auditor 2026-12-22): the admin showed the server's own English title or sentence. A card alert is known by its
 * key (card_alerts.alert_key; on the Alerts page causeKey "card:" + the key), a refusal by its reason; never by a sentence.
 */
const SERVER = "The server's own English words";
const DICTIONARIES = { en, sv, fr } as unknown as Record<string, Record<string, string>>;

/** One real key of every kind of card alert the server writes (main, S1, #444, #446). */
const KEYS = [
  "approved_fee_refund_not_sent:refund:T1", "payout_failed:po_1", "dispute:dp_1", "refund_failed:re_1", "refund_outside:ch_1:500",
  "transfer.failed:tr_1", "transfer.reversed:tr_1", "stripe_auth_refused:2026-12-22", "connect_webhook_secret_missing",
  "card_job_stuck:T1", "refund_refused:refund:T1", "transfer_unrecorded:P1", "low_balance:SEK:2026-12-22", "renewal_refused:T1:1766390000000",
  "erased_disputed:DB1", "payout_schedule:payout_pause:acct_1:H1", "payout_schedule:payout_restore:acct_1:H1",
  "transfer_refused:payout_pause:acct_1:H1", "transfer_refused:payout_restore:acct_1:H1",
  "card_debt_stuck:debt:DB1:pay:1", "company_payout_stop:D1:F1", "hold_outside:pi_1", "hold_taken_outside:pi_1",
  "card_held_late:t1", "card_part_never_charged:t1",
  "small_card_parts:R1:SEK:2026-12-23", "refund_paid_twice:RF1",
];
const UNKNOWN = ["", "new_kind:1", "dispute", "disputes:1", "connect_webhook_secret_missing_2", "refund_failed_twice:re_1", "payout_schedule:other:1", "payout_schedule:payout_paused:1", "transfer_refused:other:1", "constructor", "__proto__:1"];

const found = (causeKey: string | undefined, kind = "payment_failed"): FoundAlert => ({ alertId: "a1", ...(causeKey === undefined ? {} : { causeKey }), kind: kind as FoundAlert["kind"], level: "important", title: SERVER, titleT: { t: SERVER, a: [] }, detail: "T1", since: "2026-12-22T10:00:00Z", state: "open" });
const alertTitle = (alert: FoundAlert) => alertsFromServer([alert], [])[0]!.title;
const refusal = (status: number, reason: string, details: string[] = []) => new ApiError(status, SERVER, { code: status === 403 ? "forbidden" : status === 409 ? "conflict" : "invalid_request", reason, details });

test("every card alert has our words, on Payments and on the Alerts page", () => {
  for (const key of KEYS) {
    const words = cardAlertWords(key);
    assert.ok(words && words !== SERVER, key);
    assert.equal(cardAlertTitle({ alertKey: key, title: SERVER }), words, `Payments: ${key}`);
    assert.equal(alertTitle(found(`card:${key}`)), words, `Alerts: ${key}`);
  }
});

test("a refused transfer names its payout on the Alerts page as on Payments", () => {
  for (const key of ["transfer_refused:card_payout:PY7", "transfer_refused:card_hold_release:PY8:T2001"]) {
    const title = alertTitle(found(`card:${key}`));
    assert.equal(title, cardAlertTitle({ alertKey: key, title: SERVER }));
    assert.match(title, /PY[78]/);
  }
});

test("an unknown key keeps the server's title, so a new alert is never hidden", () => {
  for (const key of UNKNOWN) {
    assert.equal(cardAlertTitle({ alertKey: key, title: SERVER }), SERVER, `Payments: ${key}`);
    assert.equal(alertTitle(found(`card:${key}`)), SERVER, `Alerts: ${key}`);
  }
  assert.equal(alertTitle(found(undefined)), SERVER);
  assert.equal(alertTitle(found("dispute:dp_1")), SERVER, "not a card alert's cause");
  assert.equal(alertTitle(found("card:dispute:dp_1", "refund_approval")), SERVER, "another kind of alert");
});

test("the words are in English, Swedish and French", () => {
  const words = Object.values(CARD_ALERT_WORDS);
  assert.ok(words.length === KEYS.length);
  for (const text of words) {
    for (const [language, dictionary] of Object.entries(DICTIONARIES)) assert.ok(dictionary[text]?.trim(), `${language}: ${text}`);
    assert.notEqual(DICTIONARIES["sv"]![text], text, `sv: ${text}`);
    assert.notEqual(DICTIONARIES["fr"]![text], text, `fr: ${text}`);
  }
});

test("one key for two cases: the words do not say which one", () => {
  assert.doesNotMatch(cardAlertWords("hold_outside:pi_1") ?? "", /captur|cancel|taken|released/i);
  assert.doesNotMatch(cardAlertWords("company_payout_stop:D1:F1") ?? "", /left|paused|goes to/i);
});

test("the refusals have our words in three languages", () => {
  const cases: [number, string, string[]][] = [[409, "payout_goes_to_company", []], [400, "refund_too_large", []]];
  for (const [status, reason, details] of cases) {
    const text = errorText(refusal(status, reason, details));
    assert.ok(!text.includes(SERVER), reason);
    assert.notEqual(text, "Your role cannot do that.", reason);
    for (const [language, dictionary] of Object.entries(DICTIONARIES)) assert.ok(dictionary[text]?.trim(), `${language}: ${text}`);
  }
  assert.equal(markPaidErrorText(refusal(409, "payout_goes_to_company")), errorText(refusal(409, "payout_goes_to_company")));
  assert.equal(errorText(refusal(403, "another_reason")), "Your role cannot do that.");
  assert.equal(errorText(refusal(400, "a_new_reason")), SERVER);
});

test("only the title changes: level, start and order stay the server's", () => {
  const list = KEYS.map((key, i): FoundAlert => ({ ...found(`card:${key}`), alertId: `a${i}`, level: i % 2 ? "critical" : "info" }));
  assert.deepEqual(alertsFromServer(list, []).map((a) => [a.id, a.kind, a.level, a.since, a.detail]), list.map((a) => [a.alertId, a.kind, a.level, Date.parse(a.since), a.detail]));
});

test("no server sentence is compared", () => {
  const code = readFileSync(new URL("./cardAlertWords.ts", import.meta.url), "utf8");
  assert.doesNotMatch(code, /\.title|\.detail|\.message/);
});

// Order M26 (server F22 4A, f3b052fb; words: the leading session's own, ANSWERS-F 18:57): the new alert of a ride whose
// card is still held an hour after its end, card_held_late:<trip>, reads in the admin's language on Payments and Alerts.
test("card_held_late: a ride's card payment is not finished, in en, sv and fr", async () => {
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const english = "A ride's card payment is not finished";
  const want = { en: english, sv: "En resas kortbetalning är inte klar", fr: "Le paiement par carte d'une course n'est pas terminé" } as const;
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      assert.equal(cardAlertTitle({ alertKey: "card_held_late:t1", title: english }), want[language], `Payments, ${language}`);
      assert.equal(alertTitle({ ...found("card:card_held_late:t1"), title: english, titleT: { t: english, a: [] } } as FoundAlert), want[language], `Alerts, ${language}`);
    }
  } finally {
    setLanguage("en");
  }
});

// ANSWERS-B / ANSWERS-F 19:52 (server F22 5D): at the seven-day edge, one alert per ride whose card part was never
// charged, card_part_never_charged:<trip>, reads in the admin's language on Payments and Alerts.
test("card_part_never_charged: the card part of a ride was never charged, in en, sv and fr", async () => {
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const english = "The card part of a ride was never charged";
  const want = { en: english, sv: "En resas kortdel drogs aldrig", fr: "La part carte d'une course n'a jamais été débitée" } as const;
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      assert.equal(cardAlertTitle({ alertKey: "card_part_never_charged:t1", title: english }), want[language], `Payments, ${language}`);
      assert.equal(alertTitle({ ...found("card:card_part_never_charged:t1"), title: english, titleT: { t: english, a: [] } } as FoundAlert), want[language], `Alerts, ${language}`);
    }
  } finally {
    setLanguage("en");
  }
});

// ANSWERS.md 2026-12-23 03:03: the new card alert hold_taken_outside (a card hold was taken outside Movera; server H
// adds the amount to the alert) reads in the admin's words, en / sv / fr, never as hold_outside's "changed".
test("card alert hold_taken_outside: its own words in en / sv / fr", async () => {
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    assert.equal(cardAlertWords("hold_taken_outside:pi_1"), "A held card amount was taken outside Movera");
    setLanguage("sv");
    assert.equal(cardAlertWords("hold_taken_outside:pi_1"), "Ett reserverat kortbelopp drogs utanför Movera");
    setLanguage("fr");
    assert.equal(cardAlertWords("hold_taken_outside:pi_1"), "Un montant réservé sur une carte a été prélevé hors de Movera");
  } finally {
    setLanguage("en");
  }
});

// Contract v0.18.231 kind ticket_open: the server names a safety ticket apart from the other support tickets.
test("alert of a new safety ticket: its title in en / sv / fr", async () => {
  const { registerDictionary, setLanguage } = await import("../i18n/core.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  const want = { en: "Safety ticket from Sara", sv: "Säkerhetsärende från Sara", fr: "Demande de sécurité de Sara" } as const;
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      assert.equal(alertTitle({ ...found("ticket_open:t1", "ticket_open"), title: want.en, titleT: { t: "Safety ticket from {0}", a: ["Sara"] } } as FoundAlert), want[language], language);
    }
  } finally {
    setLanguage("en");
  }
});
