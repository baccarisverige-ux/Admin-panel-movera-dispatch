import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupportTicket, TicketMessage } from "../../live/types.ts";
import { finishCall, lastWords, notFinishedText, starsText, writerName } from "./ticketState.ts";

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
