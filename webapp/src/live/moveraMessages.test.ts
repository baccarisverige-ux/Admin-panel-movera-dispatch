import assert from "node:assert/strict";
import test from "node:test";
import { allConfirmed, closeCall, recipientModes, countCall, isMoveraTicket, moveraCall, parseDriverIds, recipientCount, sendIssue, showReopen, ticketTags } from "./moveraMessages.ts";
import { inboxPath } from "./supportInbox.ts";
import type { SupportTicket } from "./types.ts";

// v0.18.202 job 4 step 3 (contract.json#driverNoticeGroups.moveraSend; Fable 2026-12-05): Admin › Support "New message".
const base: SupportTicket = { ticketId: "tkt_1", openedBy: "admin", category: "help", subject: "Hej", status: "open", createdAt: "2026-12-05T08:00:00Z", updatedAt: "2026-12-05T08:00:00Z" };

test("driver ids: commas, spaces or lines; duplicates once; bad ids reported", () => {
  assert.deepEqual(parseDriverIds("drv_1, drv_2\ndrv_1  drv_3"), { ids: ["drv_1", "drv_2", "drv_3"], bad: [] });
  assert.deepEqual(parseDriverIds("drv_1 bad!id"), { ids: ["drv_1"], bad: ["bad!id"] });
});

test("one driver uses the single send; several or all the bulk send", () => {
  assert.deepEqual(moveraCall("one", ["drv 1"], "Titel", "Text"), { path: "/admin/drivers/drv%201/message", body: { text: "Text", title: "Titel" } });
  assert.deepEqual(moveraCall("several", ["drv_1", "drv_2"], "Titel", "Text"), { path: "/admin/drivers/messages", body: { driverIds: ["drv_1", "drv_2"], title: "Titel", body: "Text" } });
  assert.deepEqual(moveraCall("all", [], "Titel", "Text"), { path: "/admin/drivers/messages", body: { all: true, title: "Titel", body: "Text" } });
});

test("one rider: the server's single send to a rider, which has no title (server chat/routes.ts, POST /admin/riders/{riderId}/message)", () => {
  assert.deepEqual(moveraCall("rider", ["R 1"], "", "Text"), { path: "/admin/riders/R%201/message", body: { text: "Text" } });
  assert.equal(sendIssue("rider", [], "", "B"), "Rider id, e.g. R0042");
  assert.equal(sendIssue("rider", ["R1"], "", "B"), null);
  assert.equal(sendIssue("rider", ["R1"], "", " "), "Write the message (1-2000 characters).");
  assert.equal(countCall("rider", ["R1"], "", "B"), null);
});

test("what blocks a send: no recipient, one id for 'one', title 1-80, body 1-2000, at most 500 ids", () => {
  assert.equal(sendIssue("one", [], "T", "B"), "Choose one driver.");
  assert.equal(sendIssue("one", ["a", "b"], "T", "B"), "Choose one driver.");
  assert.equal(sendIssue("several", [], "T", "B"), "Add at least one driver id.");
  assert.equal(sendIssue("several", Array.from({ length: 501 }, (_, k) => `d${k}`), "T", "B"), "At most 500 drivers at once. Use All drivers.");
  assert.equal(sendIssue("all", [], " ", "B"), "Write a title (1-80 characters).");
  assert.equal(sendIssue("all", [], "T", "x".repeat(2001)), "Write the message (1-2000 characters).");
  assert.equal(sendIssue("several", ["a"], "T", "B"), null);
});

test("the confirm step shows how many get it; All needs the count typed", () => {
  assert.equal(recipientCount("one", ["a"], 900), 1);
  assert.equal(recipientCount("several", ["a", "b", "c"], 900), 3);
  assert.equal(recipientCount("all", [], 900), 900);
  assert.equal(allConfirmed("all", "900", 900), true);
  assert.equal(allConfirmed("all", "90", 900), false);
  assert.equal(allConfirmed("all", "", 900), false);
  assert.equal(allConfirmed("several", "", 3), true);
});

test("Movera tickets are marked; a driver's reply shows unread; the list filters by origin", () => {
  assert.equal(isMoveraTicket({ ...base, origin: "movera" }), true);
  assert.equal(isMoveraTicket(base), false);
  assert.deepEqual(ticketTags({ ...base, origin: "movera", unreadForAdmin: true }), ["From Movera", "Unread reply"]);
  assert.deepEqual(ticketTags({ ...base, origin: "person" }), []);
  assert.equal(inboxPath({ status: "", assigned: "", zoneQuery: "", origin: "movera" }, null), "/admin/tickets?limit=50&origin=movera");
  assert.equal(inboxPath({ status: "open", assigned: "", zoneQuery: "" }, null), "/admin/tickets?limit=50&status=open");
});

// Fable 2026-12-05 step 3 fixes.
test("fix 2: the confirm count is the server's dry run of the same send", () => {
  assert.deepEqual(countCall("all", [], "T", "B"), { path: "/admin/drivers/messages", body: { all: true, title: "T", body: "B", dryRun: true } });
  assert.deepEqual(countCall("several", ["a", "b"], "T", "B"), { path: "/admin/drivers/messages", body: { driverIds: ["a", "b"], title: "T", body: "B", dryRun: true } });
  assert.equal(countCall("one", ["a"], "T", "B"), null);
});

test("fix 3: a Movera ticket closes without text; a person ticket needs the answer", () => {
  assert.deepEqual(closeCall({ ...base, origin: "movera" }, ""), { path: "/admin/tickets/tkt_1/close", body: {} });
  assert.deepEqual(closeCall({ ...base, origin: "person" }, " Klart "), { path: "/admin/tickets/tkt_1/reply", body: { text: "Klart", status: "closed" } });
  assert.equal(closeCall({ ...base, origin: "person" }, " "), null);
  assert.equal(closeCall({ ...base, origin: "movera", status: "closed" }, ""), null);
});

test("fix 4: Reopen only where the server takes it: a ticket that takes no replies (solved or closed)", () => {
  assert.equal(showReopen({ ...base, origin: "movera", status: "closed" }), true);
  assert.equal(showReopen({ ...base, origin: "movera", status: "resolved" }), true);
  assert.equal(showReopen({ ...base, origin: "movera", status: "open" }), false);
  assert.equal(showReopen({ ...base, origin: "movera", status: "pending" }), false);
  assert.equal(showReopen({ ...base, origin: "person", status: "open" }), false);
  assert.equal(showReopen({ ...base, origin: "person", status: "pending" }), false);
});

// Owner 2026-12-05: several / all need drivers.broadcast; one driver stays on support.reply.
test("several and all show only with drivers.broadcast", () => {
  assert.deepEqual(recipientModes(false), ["one"]);
  assert.deepEqual(recipientModes(true), ["one", "several", "all"]);
});
