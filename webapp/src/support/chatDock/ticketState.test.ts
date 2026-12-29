import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupportTicket, TicketMessage } from "../../live/types.ts";
import { setLanguage } from "../../i18n/index.ts";
import { aiHasIt, finishCall, handedAtLine, handedText, heldText, lastWords, notFinishedText, rowMark, starsText, stoodAlone, writerName } from "./ticketState.ts";

const ticket = (extra: Partial<SupportTicket>): SupportTicket => ({ ticketId: "T1", openedBy: "rider", riderId: "R1", category: "other", subject: "x", status: "open", createdAt: "2026-12-22T09:00:00Z", updatedAt: "2026-12-22T09:00:00Z", ...extra });
const at = () => "10:32";
const said = (extra: Partial<TicketMessage>): TicketMessage => ({ messageId: "M1", from: "support", text: "x", at: "2026-12-22T09:00:00Z", ...extra });

test("not finished: who left and when, one sentence for each way a chat became free", () => {
  const left = (leftReason: SupportTicket["leftReason"], name?: string) => notFinishedText(ticket({ notFinished: true, leftAt: "2026-12-22T09:32:00Z", leftReason, leftBy: { adminId: "A1", ...(name ? { name } : {}) } }), at);
  assert.equal(left("left", "Nora"), "Not finished. Nora left this chat at 10:32. Press Claim to continue it.");
  assert.equal(left("auto", "Nora"), "Not finished. Nora did not answer in time, so this chat became free at 10:32. Press Claim to continue it.");
  assert.equal(left("staff_off", "Nora"), "Not finished. Nora no longer works with this chat since 10:32. Press Claim to continue it.");
  // No first name, or an e-mail address in its place: "Admin", never the address.
  assert.equal(left("left"), "Not finished. Admin left this chat at 10:32. Press Claim to continue it.");
  assert.equal(left("left", "nora@example.com"), "Not finished. Admin left this chat at 10:32. Press Claim to continue it.");
  assert.equal(notFinishedText(ticket({ notFinished: true }), at), "Not finished. Press Claim to continue it.");
  assert.equal(notFinishedText(ticket({ leftAt: "2026-12-22T09:32:00Z", leftBy: { adminId: "A1", name: "Nora" } }), at), null);
});

test("finish: the written answer goes with it, no empty text is ever sent", () => {
  assert.deepEqual(finishCall("T/1", "  Done.  "), { path: "/admin/tickets/T%2F1/finish", body: { text: "Done." } });
  assert.deepEqual(finishCall("T1", "  \n"), { path: "/admin/tickets/T1/finish", body: {} });
});

test("the name under a message says when it was automatic, and is never an e-mail address", () => {
  const auto = "support_took" as const;
  assert.equal(writerName(said({ adminName: "Nora" })), "Nora");
  assert.equal(writerName(said({})), "Support");
  assert.equal(writerName(said({ auto })), "Automatic message");
  assert.equal(writerName(said({ auto, adminName: "Nora" })), "Nora · Automatic message");
  assert.equal(writerName(said({ adminName: "nora@example.com" })), "Admin");
  assert.equal(writerName(said({ from: "driver" })), "Driver");
});

test("stars", () => {
  assert.deepEqual([starsText(4), starsText(5), starsText(undefined)], ["★★★★☆", "★★★★★", null]);
});

/** The six ride lines the rider app puts before the rider's words (ride_help_screen.dart prefill), as each language writes them. */
const RIDE = {
  sv: ["Resetyp: Movera", "Datum och tid: I dag, 25 dec. · 23:35", "Från: Sveavägen 1, Stockholm", "Till: Arlanda, Terminal 5", "Pris: 259,00 kr", "Betalning: Betala i bilen"],
  fr: ["Type de course\u00a0: Movera", "Date et heure\u00a0: ven. 25 déc. · 23:35", "De\u00a0: 1 rue de Rivoli", "À\u00a0: Orly", "Prix\u00a0: 12,50\u00a0€ · Annulé", "Paiement\u00a0: Visa ···· 4242"],
  en: ["Ride type: Movera", "Date and time: Fri, 25 Dec · 23:35", "From: 1 High Street", "To: Airport", "Price: €12.50", "Payment: Pay in car"],
};
const row = (text: string, from: TicketMessage["from"] = "rider") => lastWords(ticket({ lastMessage: said({ from, text }) }), undefined);

test("a row shows the rider's own words, not the ride lines the app put before them, in every language of the app", () => {
  for (const lines of Object.values(RIDE)) {
    assert.equal(row([...lines, "", "I left my bag.\nIt is black."].join("\n")), "I left my bag.\nIt is black.");
    assert.equal(row([...lines, "", "I left my bag."].join("\r\n")), "I left my bag.");
  }
  // The app also writes the day without a word before it.
  assert.equal(row([RIDE.en[0]!, "Date and time: 25 Dec · 21:38", ...RIDE.en.slice(2), "", "My bag."].join("\n")), "My bag.");
  // A plain space before the colon in French reads the same.
  assert.equal(row([...RIDE.fr.map((line) => line.replace("\u00a0:", " :")), "", "Mon sac."].join("\n")), "Mon sac.");
});

test("a row stays whole when it is only the ride lines, or when they are not all there as the app wrote them", () => {
  const whole = (text: string, from?: TicketMessage["from"]) => assert.equal(row(text, from), text);
  const { sv } = RIDE;
  whole(sv.join("\n"));
  whole([...sv, "", ""].join("\n"));
  whole("The price is not right");
  whole([...sv.slice(0, 5), "", "Min väska"].join("\n"));
  whole([sv[1], sv[0], ...sv.slice(2), "", "Min väska"].join("\n"));
  // Words the rider wrote on a line of the ride, or right under it, are never lost.
  whole([...sv.slice(0, 5), "Betalning: Kort, men jag betalade två gånger", "", "Min väska"].join("\n"));
  whole([...sv.slice(0, 4), "Pris: för högt", sv[5], "", "Min väska"].join("\n"));
  whole([...sv, "Min väska"].join("\n"));
  assert.equal(row([...sv, "", "Hej"].join("\n"), "support"), `Support: ${[...sv, "", "Hej"].join("\n")}`);
});

/** Contract v0.18.323 (contract.json#supportDesk.aiFirst): the AI's part of a conversation, as the staff see it. */
test("the AI's messages carry the AI's name; the hand-over and the emergency line are the server's own, without a name", () => {
  assert.equal(writerName(said({ auto: "ai" })), "Orbit");
  assert.deepEqual((["ai_handed", "emergency", "support_joined"] as const).map((auto) => stoodAlone(said({ auto }))), [true, true, true]);
  assert.deepEqual([said({ auto: "ai" }), said({ auto: "finished" }), said({}), said({ from: "rider" })].map(stoodAlone), [false, false, false, false]);
  const last = (extra: Partial<TicketMessage>) => lastWords(ticket({ lastMessage: said(extra) }), undefined);
  assert.equal(last({ auto: "ai", text: "The price followed the new address." }), "Orbit: The price followed the new address.");
  assert.equal(last({ auto: "ai_handed", text: "I am passing you to an agent." }), "I am passing you to an agent.");
  assert.equal(last({ auto: "emergency", text: "Call 112 now" }), "Call 112 now");
  // As before for every other automatic message, also one this page does not know.
  assert.equal(last({ auto: "finished" }), "Automatic message: x");
  assert.equal(last({ auto: "something_new" as never }), "Automatic message: x");
});

test("who has the chat now: the AI only while it writes, talks or waits for his answer; an older or unknown value is a person's chat, as before", () => {
  const has = (aiState?: string) => aiHasIt(ticket(aiState ? { aiState: aiState as never } : {}));
  assert.deepEqual(["thinking", "talking", "asked", "offered"].map(has), [true, true, true, true]);
  assert.deepEqual([has("handed"), has("solved"), has("something_new"), has()], [false, false, false, false]);
  const mark = (extra: Partial<SupportTicket>) => rowMark(ticket(extra))?.text ?? null;
  assert.equal(mark({ aiState: "talking" }), "Orbit is on it");
  // In danger the staff are called while the AI still answers: both are said.
  const nora = { assignedTo: { adminId: "A1", name: "Nora" } };
  assert.equal(mark({ aiState: "offered", ...nora }), "Orbit is on it · Nora is on it");
  assert.equal(mark({ aiState: "handed", ...nora }), heldText(ticket(nora)));
  assert.equal(mark({ aiState: "handed" }), null);
  assert.equal(mark({ aiState: "solved", status: "resolved" }), "Orbit");
  assert.equal(mark({ status: "resolved" }), null);
});

const REASONS = ["not_solved", "asked_person", "does_not_know", "no_fact", "text_refused", "too_long", "limit", "error", "slow", "budget", "switched_off", "staff"] as const;
test("why it was handed over: each of the contract's twelve reasons has its own words in every language; a new reason only says that it was", () => {
  try {
    for (const language of ["en", "sv", "fr"] as const) {
      setLanguage(language);
      const texts = REASONS.map((handedReason) => handedText(ticket({ aiState: "handed", handedAt: "2026-12-22T09:05:00Z", handedReason })));
      assert.equal(new Set(texts).size, REASONS.length, language);
      for (const text of texts) assert.doesNotMatch(text ?? "", /_|undefined|null/);
    }
  } finally {
    setLanguage("en");
  }
  assert.equal(handedText(ticket({})), null);
  const unknown = handedText(ticket({ handedAt: "2026-12-22T09:05:00Z", handedReason: "something_new" as never }));
  assert.ok(unknown && !unknown.includes("something_new"));
});

test("where the hand-over stands: right before the server's line, also with the emergency line in front; without a line, where its time falls", () => {
  const lines = (...messages: Partial<TicketMessage>[]) => messages.map((extra, n) => said({ messageId: `M${n}`, ...extra }));
  const handedAt = "2026-12-22T09:05:00Z";
  const at = (messages: TicketMessage[]) => handedAtLine(ticket({ handedAt, messages }));
  const early = "2026-12-22T09:00:00Z", late = "2026-12-22T09:10:00Z";
  assert.equal(at(lines({ from: "rider", at: early }, { auto: "ai", at: early }, { auto: "ai_handed", at: handedAt }, { at: late })), 2);
  assert.equal(at(lines({ from: "rider", at: early }, { auto: "emergency", at: handedAt }, { auto: "ai_handed", at: handedAt })), 1);
  // The AI did not work: no line in the chat, the staff still see it.
  assert.equal(at(lines({ from: "rider", at: early }, { at: late })), 1);
  assert.equal(at(lines({ from: "rider", at: early })), 1);
  assert.equal(handedAtLine(ticket({ messages: lines({}) })), -1);
});

// Orbit repair 2026-12-29 (owner 2026-12-29, choice a): the AI is called Orbit, the name the contract copy gives.
test("the AI's name is the contract's: Orbit", async () => {
  const { AI_NAME } = await import("./ticketState.ts");
  const { readFileSync } = await import("node:fs");
  const contract = JSON.parse(readFileSync(new URL("../../../../contracts/contract.json", import.meta.url), "utf8")) as { supportDesk: { aiFirst: { words: { name: string } } } };
  assert.equal(contract.supportDesk.aiFirst.words.name, "Orbit");
  assert.equal(AI_NAME, contract.supportDesk.aiFirst.words.name);
});
