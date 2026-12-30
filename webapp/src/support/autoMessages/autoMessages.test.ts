import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_MESSAGES } from "./defaults.ts";
import { draftKey, draftOf, draftSaved, setDraft } from "./drafts.ts";
import { AutoMessagesConflict, FREE_AFTER_DEFAULT, FREE_LIMITS, MESSAGE_LANGS, SECTIONS, WAIT_LIMITS, isAdded, issueOf, minutesOf, newMessage, sameValue, saveBody, timeOf, withWhen, type AutoMessagesValue } from "./model.ts";
import { standInAdapter } from "./standIn.ts";
import { PAGE_TEXTS, say, timeText, whenText } from "./texts.ts";

const value = (): AutoMessagesValue => ({ messages: structuredClone([...DEFAULT_MESSAGES]), autoFreeMinutes: FREE_AFTER_DEFAULT });

test("the standard messages: one per 'when', the approved English, 10 minutes and 24 hours, on and off as the picture", () => {
  assert.deepEqual(DEFAULT_MESSAGES.map((m) => [m.when, m.on, m.minutes, m.text.en]), [
    ["person_wrote", true, undefined, "Thank you for your message. We have received it and will answer you here as soon as we can."],
    ["support_took", true, undefined, "Hi, I am {name} from Movera Support. I will help you with this."],
    ["support_silent", false, 10, "Thank you for waiting. We are still working on your question."],
    ["person_silent", false, 1440, "Do you still need help? Just write to us here."],
    ["finished", true, undefined, "Your conversation is now finished. Thank you for contacting Movera. If you need more help, you are welcome to write to us again."],
  ]);
  assert.deepEqual(SECTIONS.flatMap((s) => [...s.whens]), DEFAULT_MESSAGES.map((m) => m.when));
  assert.equal(FREE_AFTER_DEFAULT, 60);
});

test("the Swedish and French the owner approved (2026-12-22), word for word", () => {
  assert.deepEqual(DEFAULT_MESSAGES.map((m) => [m.when, m.text.sv, m.text.fr]), [
    ["person_wrote", "Tack för ditt meddelande. Vi har tagit emot det och svarar dig här så snart vi kan.", "Merci pour votre message. Nous l'avons bien reçu et nous vous répondrons ici dès que possible."],
    ["support_took", "Hej, jag är {name} från Movera Support. Jag hjälper dig med det här.", "Bonjour, je suis {name} du support Movera. Je vais vous aider."],
    ["support_silent", "Tack för att du väntar. Vi arbetar fortfarande med din fråga.", "Merci de votre patience. Nous travaillons toujours sur votre question."],
    ["person_silent", "Behöver du fortfarande hjälp? Skriv till oss här.", "Avez-vous encore besoin d'aide ? Écrivez-nous ici."],
    ["finished", "Din konversation är nu avslutad. Tack för att du kontaktade Movera. Om du behöver mer hjälp är du välkommen att skriva till oss igen.", "Votre conversation est maintenant terminée. Merci d'avoir contacté Movera. Si vous avez encore besoin d'aide, n'hésitez pas à nous écrire à nouveau."],
  ]);
});

test("{name} and the other places are the same in all three languages, and nothing is left in English", () => {
  const places = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const m of DEFAULT_MESSAGES) for (const lang of ["sv", "fr"] as const) {
    assert.deepEqual(places(m.text[lang]), places(m.text.en), `${m.when} ${lang}`);
    assert.notEqual(m.text[lang], m.text.en);
  }
  const same = new Set(["minutes", "hours", "minuteOne", "minuteMany", "noTime"]);
  for (const key of Object.keys(PAGE_TEXTS.en) as (keyof typeof PAGE_TEXTS.en)[]) for (const lang of ["sv", "fr"] as const) {
    assert.deepEqual(places(PAGE_TEXTS[lang][key]), places(PAGE_TEXTS.en[key]), `${key} ${lang}`);
    if (!same.has(key)) assert.notEqual(PAGE_TEXTS[lang][key], PAGE_TEXTS.en[key], `${key} ${lang}`);
  }
  assert.match(say("intro", {}, "en"), /\{name\} becomes the first name/);
});

test("the heading follows the time, in minutes or hours, one or many", () => {
  assert.equal(whenText("support_silent", 10, "en"), "When support has not answered for 10 minutes");
  assert.equal(whenText("person_silent", 1440, "en"), "When the person has not answered for 24 hours");
  assert.deepEqual(MESSAGE_LANGS.map((lang) => timeText(60, lang)), ["1 hour", "1 timme", "1 heure"]);
  assert.deepEqual(MESSAGE_LANGS.map((lang) => timeText(1, lang)), ["1 minute", "1 minut", "1 minute"]);
  assert.equal(timeText(90, "en"), "90 minutes");
});

test("a time is a whole number from 1 minute to 7 days", () => {
  assert.equal(minutesOf({ amount: "2", unit: "h" }, WAIT_LIMITS), 120);
  assert.equal(minutesOf({ amount: "168", unit: "h" }, WAIT_LIMITS), 10_080);
  for (const amount of ["", "0", "-5", "1.5", "1e3", "ten", "10081"]) assert.equal(minutesOf({ amount, unit: "min" }, WAIT_LIMITS), null, amount);
  assert.equal(minutesOf({ amount: "169", unit: "h" }, WAIT_LIMITS), null);
  for (const [amount, unit, minutes] of [["9", "min", null], ["10", "min", 10], ["24", "h", 1440], ["25", "h", null]] as const) assert.equal(minutesOf({ amount, unit }, FREE_LIMITS), minutes, `${amount} ${unit}`);
  assert.deepEqual(timeOf(120), { amount: "2", unit: "h" });
  assert.deepEqual(timeOf(null), { amount: "", unit: "min" });
});

test("an added message is off and empty, gets a time only when it needs one, and only added ones can be removed", () => {
  const added = newMessage("n1", "support_silent");
  assert.deepEqual([added.on, added.minutes, added.text], [false, 10, { en: "", sv: "", fr: "" }]);
  assert.equal("minutes" in newMessage("n2", "finished"), false);
  assert.equal(withWhen({ ...added, minutes: 25 }, "person_silent").minutes, 25);
  assert.equal("minutes" in withWhen(added, "finished"), false);
  // By id, not by place: an added message that comes first is still the added one.
  assert.deepEqual([added, ...DEFAULT_MESSAGES].filter(isAdded), [added]);
});

test("a missing text in any language, or a missing time, stops the save", () => {
  assert.equal(issueOf(value()), null);
  const noFrench = value();
  noFrench.messages[1]!.text.fr = "  ";
  assert.deepEqual(issueOf(noFrench), { kind: "text", message: noFrench.messages[1], lang: "fr" });
  const noTime = value();
  noTime.messages[2]!.minutes = null;
  assert.equal(issueOf(noTime)?.kind, "time");
  for (const lang of MESSAGE_LANGS) for (const [at, allowed] of [false, true, false, false, true].entries()) {
    const named = value();
    named.messages[at]!.text[lang] = "Hi {name}";
    assert.equal(issueOf(named)?.kind, allowed ? undefined : "name", `${lang} ${named.messages[at]!.when}`);
  }
  assert.equal(issueOf({ ...value(), autoFreeMinutes: null })?.kind, "free");
});

test("only a Super admin's save carries the hour; a save with it from somebody else is refused", async () => {
  assert.equal(saveBody("SE", 1, { ...value(), autoFreeMinutes: 30 }, true).autoFreeMinutes, 30);
  assert.equal("autoFreeMinutes" in saveBody("SE", 1, { ...value(), autoFreeMinutes: 30 }, false), false);
  await assert.rejects(standInAdapter({ isSuper: false }).save(saveBody("SE", 1, value(), true)), /forbidden/);
});

test("per country, and somebody else's newer save is never overwritten", async () => {
  const adapter = standInAdapter({ isSuper: true });
  await adapter.save(saveBody("SE", 1, { ...value(), autoFreeMinutes: 30 }, true));
  assert.equal((await adapter.load("SE")).autoFreeMinutes, 30);
  assert.equal((await adapter.load("FR")).autoFreeMinutes, 60);
  await assert.rejects(adapter.save(saveBody("SE", 1, value(), true)), AutoMessagesConflict);
});

test("unsaved changes: kept per admin and country; a finished save drops only what was sent", () => {
  const key = draftKey("A1", "SE");
  const sent = { ...value(), autoFreeMinutes: 30, rev: 1 };
  setDraft(key, sent);
  assert.equal(draftOf(draftKey("A2", "SE")), undefined);
  assert.equal(draftOf(draftKey("A1", "FR")), undefined);
  const later = { ...sent, autoFreeMinutes: 45 };
  setDraft(key, later);
  draftSaved(key, sent, 2);
  assert.deepEqual(draftOf(key), { ...later, rev: 2 });
  draftSaved(key, draftOf(key)!, 3);
  assert.equal(draftOf(key), undefined);
  assert.equal(sameValue(value(), value()), true);
  assert.equal(sameValue(value(), later), false);
});

test("the standard texts (three of them on) are never a fallback in the panel: only the stand-in and tests read them", () => {
  const dir = new URL("./", import.meta.url);
  const readers = readdirSync(dir).filter((name) => /from "\.\/(defaults|standIn)(\.ts)?"/.test(readFileSync(new URL(name, dir), "utf8")));
  assert.deepEqual(readers.sort(), ["autoMessages.test.ts", "liveAdapter.test.ts", "standIn.ts"]);
});

// Owner 2026-12-27 19:30 local (Rules plan/PRIORITY.md A3-3 "ONE PART OUT", plan/2027.md no. 22): the Support page of
// 2026 leaves WITHOUT the message `reopened`: the admin does not offer it; its code stays, nothing is deleted.
test("2026: an added message under End is not offered 'When support opens the conversation again'; one saved before stays shown with its choice", async () => {
  const { OFFER_REOPENED, REOPENED, REOPENED_MESSAGE, whensOf } = await import("./model.ts");
  assert.equal(OFFER_REOPENED, false);
  const end = SECTIONS.find((s) => s.id === "end")!;
  const added = newMessage("m1", "finished");
  assert.deepEqual(whensOf(end.id, end.whens, added, [...DEFAULT_MESSAGES, added]), ["finished"]);
  // A list that already holds it (saved before this release): shown, so staff can switch it off; never removed.
  const saved = { ...REOPENED_MESSAGE, on: true };
  assert.deepEqual(whensOf(end.id, end.whens, saved, [...DEFAULT_MESSAGES, saved]), ["finished", REOPENED]);
  // The code stays: switched back on, it offers the choice as before (one such message only).
  assert.deepEqual(whensOf(end.id, end.whens, added, [...DEFAULT_MESSAGES, added], true), ["finished", REOPENED]);
  assert.deepEqual(whensOf(end.id, end.whens, added, [...DEFAULT_MESSAGES, saved, added], true), ["finished"]);
  const beginning = SECTIONS.find((s) => s.id === "beginning")!;
  assert.deepEqual(whensOf(beginning.id, beginning.whens, added, [added], true), ["person_wrote", "support_took"]);
});
