import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupportTicket, TicketMessage } from "../../live/types.ts";
import { finishCall, notFinishedText, starsText, writerName } from "./ticketState.ts";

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
