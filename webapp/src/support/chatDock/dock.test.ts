import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupportTicket, TicketMessage } from "../../live/types.ts";
import { answerSent, clearAnswerDrafts, draftOf, editAnswerDraft } from "./answerDrafts.ts";
import { NO_ZONE_REFRESH_MS, myChats, personPath, refreshEvery, unreadCount } from "./dock.ts";

const ticket = (ticketId: string, extra: Partial<SupportTicket> = {}): SupportTicket => ({ ticketId, openedBy: "rider", riderId: "R1", category: "other", subject: ticketId, status: "open", createdAt: "2026-12-22T09:00:00Z", updatedAt: "2026-12-22T09:00:00Z", assignedTo: { adminId: "A1" }, ...extra });
const said = (...from: TicketMessage["from"][]): TicketMessage[] => from.map((f, at) => ({ messageId: `M${at + 1}`, from: f, text: "x", at: "2026-12-22T09:00:00Z" }));

test("tabs: only my chats that are not finished, oldest first whoever wrote last", () => {
  const rows = [ticket("new", { createdAt: "2026-12-22T10:00:00Z" }), ticket("old", { updatedAt: "2026-12-22T12:00:00Z" }), ticket("hers", { assignedTo: { adminId: "A2" } }), ticket("free", { assignedTo: undefined } as unknown as Partial<SupportTicket>), ticket("closed", { status: "closed" }), ticket("waiting", { status: "pending", createdAt: "2026-12-22T11:00:00Z" })];
  assert.deepEqual(myChats(rows, "A1").map((c) => c.ticketId), ["old", "new", "waiting"]);
  assert.deepEqual(myChats(rows, undefined).map((c) => c.ticketId), []);
});

test("number on a tab: the person's messages after our last answer that I have not seen", () => {
  assert.equal(unreadCount(undefined, undefined), 0);
  assert.equal(unreadCount(said("rider"), undefined), 1);
  assert.equal(unreadCount(said("rider", "support"), undefined), 0);
  assert.equal(unreadCount(said("rider", "support", "rider", "rider"), undefined), 2);
  assert.equal(unreadCount(said("rider", "support", "rider", "rider"), "M3"), 1);
  assert.equal(unreadCount(said("rider", "support", "rider", "rider"), "M4"), 0);
  assert.equal(unreadCount(said("rider", "support", "rider"), "M1"), 1);
});

test("the tabs read again by themselves only while I hold a chat without a zone", () => {
  assert.equal(refreshEvery([]), false);
  assert.equal(refreshEvery([ticket("a", { zoneId: "Z001" })]), false);
  assert.equal(refreshEvery([ticket("a", { zoneId: "Z001" }), ticket("b")]), NO_ZONE_REFRESH_MS);
});

test("the name opens the right person's page, also when staff opened the ticket", () => {
  assert.equal(personPath(ticket("a")), "/riders/R1");
  assert.equal(personPath(ticket("a", { openedBy: "admin" })), "/riders/R1");
  assert.equal(personPath(ticket("a", { openedBy: "driver", driverId: "D1" })), "/drivers/D1");
});

test("typed words belong to their own ticket; a send never eats words typed after it; sign-out empties all", () => {
  editAnswerDraft("a", { text: "for a" });
  editAnswerDraft("b", { text: "for b" });
  answerSent("a", "for a");
  assert.equal(draftOf("a").text, "");
  assert.equal(draftOf("b").text, "for b");
  answerSent("b", "an older text");
  assert.equal(draftOf("b").text, "for b");
  clearAnswerDrafts();
  assert.equal(draftOf("b").text, "");
});

test("an automatic message is no answer: the person's messages before it stay counted", () => {
  const messages = said("support", "rider", "rider", "support");
  messages[3]!.auto = "person_wrote";
  assert.equal(unreadCount(messages, undefined), 2);
  assert.equal(unreadCount(messages, "M3"), 0);
});
