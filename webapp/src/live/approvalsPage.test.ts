import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { MENU, MENU_GROUPS, opensPage, pageForPath } from "../nav.ts";
import { keyMatches } from "./adminEvents.ts";
import { shortId } from "./format.ts";
import { ACTION_LABEL } from "./secondApproval.ts";
import {
  APPROVALS_KEY, aboutLine, approveSentence, askedLine, dayText, decidedLine, detailsOf, detailsMissing, earlierLines, mayDecide, payerText, periodText, readHistory, readWaiting,
  refundedText, refusalText, requestOf, sendDecision, shown, signedAmount, tripIdOf, whenText, type ApprovalRequest,
} from "./approvals.ts";

/** The Approvals page (owner 25 Dec): what each line says. Shapes: contract 0.18.320, every new field optional. */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const raw = (extra: Record<string, unknown> = {}) => ({ approvalId: "AP1", action: "trip.refund", targetType: "trip", targetId: "T2001", status: "pending_approval", requestedBy: "A2", requestedAt: "2026-12-25T09:00:00Z", amount: SEK(250000), ...extra });
const item = (extra: Record<string, unknown> = {}): ApprovalRequest => requestOf(raw(extra))!;
const flat = (text: string | null) => (text ?? "").replace(/[\u00a0\u202f]/g, " ");
const NOW = new Date("2026-12-25T12:00:00Z");

test("the menu: Approvals is the last line of the first group, for who decides or can ask for money", () => {
  const line = MENU.find((m) => m.id === "approvals");
  assert.ok(line);
  assert.equal(line.label, "Approvals");
  assert.equal(line.permission, "approval.decide");
  for (const right of ["approval.decide", "finance.edit", "payments.refund", "trips.intervene"]) assert.ok(opensPage(line, (p) => p === right), right);
  assert.equal(opensPage(line, (p) => p === "trips.read"), false);
  assert.equal(line.group, MENU_GROUPS[0]);
  assert.equal(MENU.filter((m) => m.group === MENU_GROUPS[0]).at(-1)?.id, "approvals");
  assert.equal(pageForPath("/approvals")?.id, "approvals");
});

test("the admin event of an approval refreshes the number, the list, the history and the window", () => {
  for (const part of ["waiting", "history", "details"]) assert.ok(keyMatches({ type: "approval.changed" }, [...APPROVALS_KEY, part]));
});

test("the new fields are read when they come, and left out when they do not", () => {
  const old = item();
  for (const field of ["requestedByName", "decidedByName", "reason", "closedBy", "moneyDirection", "expiresAt"] as const) assert.equal(old[field], undefined);
  const full = item({ requestedByName: "Sara", decidedByName: "Erik", reason: "Too high", closedBy: "changed", moneyDirection: "taken", expiresAt: "2026-12-26T09:00:00Z" });
  assert.deepEqual([full.requestedByName, full.decidedByName, full.reason, full.closedBy, full.moneyDirection, full.expiresAt], ["Sara", "Erik", "Too high", "changed", "taken", "2026-12-26T09:00:00Z"]);
  assert.equal(item({ moneyDirection: "sideways", closedBy: "x", requestedByName: "  " }).moneyDirection, undefined);
  assert.equal(requestOf({ nothing: 1 }), null);
});

test("+ when a person gets money, − when it is taken; an adjustment and a pay change by the server's direction only", () => {
  const signed = (extra: Record<string, unknown>) => flat(signedAmount(item(extra)));
  for (const action of ["trip.refund", "refund.paid", "rider.fee_stripe_refund", "money.wallet_credit", "money.payout_create", "money.payout_run", "money.driver_bonus", "money.reverse_no_show"]) assert.equal(signed({ action }), "+2 500,00 kr", action);
  for (const action of ["money.payout_adjustment", "money.driver_pay", "trip.adjust"]) {
    assert.equal(signed({ action, moneyDirection: "taken" }), "−2 500,00 kr", action);
    assert.equal(signed({ action, moneyDirection: "added" }), "+2 500,00 kr", action);
    // An older server does not say which: no sign is guessed.
    assert.equal(signed({ action }), "2 500,00 kr", action);
  }
  assert.equal(signedAmount(item({ amount: undefined })), null);
  assert.equal(signed({ amount: undefined, action: "money.payout_run", run: { count: 2, total: [SEK(100), { amountMinor: 200, currency: "EUR" }] } }).match(/\+[0-9]|\+€/g)?.length, 2);
});

test("who asked: the name, or you on your own waiting request, never an invented name", () => {
  const at = whenText("2026-12-25T09:00:00Z", NOW);
  assert.equal(askedLine(item({ requestedByName: "Sara" }), "A1", NOW), `Asked by Sara · ${at}`);
  assert.equal(askedLine(item({ requestedByName: "Sara" }), "A2", NOW), `Asked by you · ${at}`);
  assert.equal(askedLine(item(), "A1", NOW), `Requested · ${at}`);
  assert.equal(askedLine(item({ status: "approved", requestedByName: "Sara" }), "A2", NOW), `Asked by Sara · ${at}`);
});

test("the year is written only when it is another year", () => {
  assert.doesNotMatch(whenText("2026-12-25T09:00:00Z", NOW), /2026/);
  assert.match(whenText("2025-12-20T09:00:00Z", NOW), /2025/);
});

test("how a request ended: approved, refused, expired, closed because the list had changed", () => {
  const at = whenText("2026-12-25T10:00:00Z", NOW);
  const end = (extra: Record<string, unknown>) => decidedLine(item({ decidedAt: "2026-12-25T10:00:00Z", ...extra }), NOW);
  assert.equal(end({ status: "approved", decidedByName: "Erik" }), `Approved by Erik · ${at}`);
  assert.equal(end({ status: "approved" }), `Approved · ${at}`);
  assert.equal(end({ status: "rejected", decidedByName: "Erik" }), `Rejected by Erik · ${at}`);
  assert.equal(decidedLine(item({ status: "expired", expiresAt: "2026-12-25T10:00:00Z" }), NOW), `Expired · ${at}`);
  assert.equal(decidedLine(item({ status: "expired" }), NOW), "Expired");
  // The admin approved it and the server closed it: nobody refused.
  assert.equal(end({ status: "rejected", decidedByName: "Erik", closedBy: "changed" }), `Rejected · ${at}`);
  assert.equal(decidedLine(item(), NOW), null);
});

test("the row names the ride by the kind of request, with the short number the other pages use", () => {
  const trip = "trp_01MAQ3G1X8W7K5TMA17H0VEJVD";
  const rider = "rdr_01MAQ3G1X8W7K5TMA17H0VEJVD";
  // The server files a refund under "refund" and a fee refund under "rider"; both carry the ride's id.
  for (const [action, targetType] of [["trip.refund", "refund"], ["rider.fee_stripe_refund", "rider"], ["money.driver_bonus", "trip"]]) {
    const row = item({ action, targetType, targetId: trip, reason: "Too high" });
    assert.equal(tripIdOf(row), trip);
    assert.equal(aboutLine(row), `Trip ${shortId(trip)} · Too high`);
  }
  const credit = item({ action: "money.wallet_credit", targetType: "rider", targetId: rider });
  assert.equal(tripIdOf(credit), null);
  assert.equal(aboutLine(credit), `Rider ${shortId(rider)}`);
  assert.equal(aboutLine(item({ action: "money.payout_run", targetType: "payout", targetId: "SE:x", run: { count: 2, total: [SEK(100)] } })), "2 driver payouts");
});

test("the row names the person by the first name when the server sends one, else by the short number", () => {
  const id = "drv_01MAQ3G1X8W7K5TMA17H0VEJVD";
  const adjust = { action: "money.payout_adjustment", targetType: "driver", targetId: id, reason: "Paid twice" };
  assert.equal(aboutLine(item({ ...adjust, person: { type: "driver", id, firstName: "Karim" } })), "Karim · Paid twice");
  assert.equal(aboutLine(item({ ...adjust, person: { type: "driver", id } })), `Driver ${shortId(id)} · Paid twice`);
  // A request about a ride names the ride, as in the picture; the person stands in the window.
  assert.equal(aboutLine(item({ targetType: "refund", person: { type: "rider", id: "R1", firstName: "Anna" } })), "Trip T2001");
});

test("a weekly run of one payout is said in the singular", () => {
  const one = item({ action: "money.payout_run", targetType: "payout", run: { count: 1, total: [SEK(100)] } });
  assert.equal(aboutLine(one), "1 driver payout");
  assert.equal(approveSentence(one), "The payout can be paid to the driver. If the list has changed since the request, nothing is paid and the request is refused.");
});

test("a weekly run: number and country in the row; the period only when the server sends both its ends", () => {
  const run = (extra: Record<string, unknown> = {}) => item({ action: "money.payout_run", targetType: "payout", targetId: "SE:x", reason: "Checked", run: { count: 5, total: [SEK(100)] }, ...extra });
  assert.equal(aboutLine(run({ country: "SE" })), "5 driver payouts · Sweden");
  assert.equal(aboutLine(run()), "5 driver payouts · Checked");
  const both = run({ country: "SE", periodStart: "2026-12-14T07:00:00.000Z", periodEnd: "2026-12-21T07:00:00.000Z" });
  assert.equal(periodText(both, NOW), `${dayText("2026-12-14T07:00:00Z", NOW)} – ${dayText("2026-12-21T07:00:00Z", NOW)} · Sweden`);
  // A country may pay every two weeks: the start is never worked out from the end.
  assert.equal(periodText(run({ country: "SE", periodEnd: "2026-12-21T07:00:00.000Z" }), NOW), null);
});

test("already refunded: the date only when one approved refund of the same ride is that whole amount", () => {
  const ride = { tripId: "T2001", price: SEK(290000), refunded: SEK(30000) };
  const old = (extra: Record<string, unknown> = {}) => raw({ approvalId: "E1", targetType: "refund", status: "approved", amount: SEK(30000), decidedAt: "2026-12-24T10:00:00Z", ...extra });
  const say = (earlier: unknown[], refunded = SEK(30000)) => flat(refundedText(detailsOf({ approval: raw(), ride: { ...ride, refunded }, earlier: { items: earlier, more: false } })!, NOW));
  const dated = `300,00 kr · ${dayText("2026-12-24T10:00:00Z", NOW)}`;
  assert.equal(say([old()]), dated);
  for (const other of [[], [old({ targetId: "T9" })], [old({ amount: SEK(10000) })], [old({ status: "rejected" })], [old({ action: "money.driver_bonus" })], [old(), old({ approvalId: "E2" })]]) assert.equal(say(other), "300,00 kr");
  assert.equal(say([old()], SEK(0)), "None");
  assert.equal(refundedText(detailsOf({ approval: raw() })!, NOW), null);
});

test("the reason of a refusal; a run that had changed says so in plain words, not in the server's code", () => {
  assert.equal(refusalText(item({ status: "rejected", decisionNote: "The price is right." })), "The price is right.");
  assert.equal(refusalText(item({ status: "rejected" })), null);
  assert.equal(refusalText(item({ status: "approved", decisionNote: "fine" })), null);
  assert.equal(refusalText(item({ status: "rejected", closedBy: "changed", action: "money.payout_run", decisionNote: "run_changed: The run changed." })), "The list has changed since the request: nothing was paid.");
  assert.equal(refusalText(item({ status: "rejected", closedBy: "changed", action: "money.payout_create", decisionNote: "payout_changed: x" })), "The payout changed since it was asked. Ask again.");
});

test("if you approve: one sentence per kind of request; the exact one when the method or the direction is known", () => {
  for (const action of Object.keys(ACTION_LABEL)) assert.ok(approveSentence(item({ action, run: { count: 5, total: [SEK(100)] } })), action);
  assert.match(flat(approveSentence(item())), /^The rider is refunded 2 500,00 kr\. Paid in the car: .* Paid by card: /);
  // A card ride has the same sentence as a ride whose way of paying is not known: it says where the money goes for both.
  assert.equal(approveSentence(item(), "card"), approveSentence(item()));
  assert.equal(flat(approveSentence(item(), "cash")), "The rider is refunded 2 500,00 kr and chooses where the money goes.");
  assert.equal(approveSentence(item(), "wallet"), approveSentence(item()));
  const adjust = (direction?: string) => flat(approveSentence(item({ action: "money.payout_adjustment", moneyDirection: direction })));
  assert.equal(adjust("added"), "2 500,00 kr is added to the driver's next payout.");
  assert.equal(adjust("taken"), "2 500,00 kr is taken from the driver's next payout.");
  assert.equal(adjust(), "2 500,00 kr is added to the driver's next payout, or taken from it.");
  // No sentence with a hole where the amount or the count should be.
  assert.equal(approveSentence(item({ amount: undefined })), null);
  assert.equal(approveSentence(item({ action: "money.payout_run" })), null);
  assert.equal(approveSentence(item({ action: "something.else" })), null);
});

test("who pays is shown only when the server says it", () => {
  assert.equal(payerText(undefined, undefined), null);
  assert.equal(payerText("movera", "goodwill"), "Goodwill: Movera pays");
  assert.equal(payerText("movera", "movera_fault"), "Movera's fault: Movera pays");
  assert.equal(payerText("movera", undefined), "Movera pays");
  assert.equal(payerText("driver", "driver_fault"), "The driver pays");
});

test("a request may be decided by another admin with the right, while it waits", () => {
  assert.equal(mayDecide(item(), "A1", true), true);
  assert.equal(mayDecide(item(), "A2", true), false);
  assert.equal(mayDecide(item(), "A1", false), false);
  assert.equal(mayDecide(item({ status: "approved" }), "A1", true), false);
});

test("the list holds money requests only, as the queue in Payments does", () => {
  assert.equal(shown(item({ amount: undefined })), true);
  assert.equal(shown(item({ action: "other.change" })), true);
  assert.equal(shown(item({ action: "other.change", amount: undefined })), false);
});

test("every waiting request is read, page after page; the history is read one page at a time", async () => {
  const paths: string[] = [];
  const client = { json: async (path: string) => { paths.push(path); return path.includes("cursor=c1") ? { items: [raw({ approvalId: "AP2" })], nextCursor: null } : { items: [raw(), { bad: 1 }], nextCursor: "c1" }; } } as never;
  assert.deepEqual((await readWaiting(client)).map((i) => i.approvalId), ["AP1", "AP2"]);
  assert.ok(paths.every((p) => p.startsWith("/admin/approvals?") && p.includes("status=pending_approval")));
  paths.length = 0;
  const page = await readHistory(client, null);
  assert.deepEqual([page.items.length, page.nextCursor], [1, "c1"]);
  assert.deepEqual(new URLSearchParams(paths[0]!.split("?")[1]).getAll("status"), ["approved", "rejected", "expired"]);
  assert.equal(paths.length, 1);
  await readHistory(client, "c1");
  assert.match(paths[1]!, /cursor=c1/);
});

test("the details: an absent field stays absent; an older server without the read is not an error", () => {
  const none = detailsOf({ approval: raw() });
  assert.deepEqual([none?.person, none?.ride, none?.payer, none?.payouts, none?.earlier], [undefined, undefined, undefined, undefined, []]);
  assert.equal(detailsOf({}), null);
  const full = detailsOf({ approval: raw(), person: { type: "rider", id: "R1", firstName: "Anna" }, ride: { tripId: "T2001", pickupAddress: "A", dropoffAddress: "B", price: SEK(290000), paymentMethod: "cash", refunded: SEK(0) }, payer: "movera", earlier: { items: [raw({ approvalId: "AP0", status: "approved" })], more: false } });
  assert.equal(full?.person?.firstName, "Anna");
  assert.deepEqual(full?.ride?.refunded, SEK(0));
  assert.equal(earlierLines(full!, NOW).length, 1);
  assert.match(flat(earlierLines(full!, NOW)[0]!), /^\+2 500,00 kr · .* · Approved$/);
  assert.equal(detailsMissing({ status: 404, reason: undefined }), true);
  assert.equal(detailsMissing({ status: 404, reason: "approval_not_found" }), false);
  assert.equal(detailsMissing({ status: 403, reason: "missing_permission" }), false);
});

test("an approval the server turned down because the list had changed is not told as approved", async () => {
  const posts: unknown[] = [];
  const client = (answer: unknown) => ({ post: async (path: string, body: unknown, key: string) => { posts.push([path, body, Boolean(key)]); return answer; } }) as never;
  assert.equal(await sendDecision(client(raw({ status: "approved" })), "AP1", "approve", ""), "Approved.");
  assert.equal(await sendDecision(client(raw({ status: "rejected" })), "AP2", "reject", ""), "Rejected.");
  assert.equal(await sendDecision(client(raw({ status: "rejected", closedBy: "changed", action: "money.payout_run" })), "AP3", "approve", ""), "The list has changed since the request: nothing was paid.");
  assert.equal(await sendDecision(client(raw({ status: "rejected", action: "money.payout_run", decisionNote: "run_changed: x" })), "AP4", "approve", ""), "The list has changed since the request: nothing was paid.");
  assert.deepEqual(posts[0], ["/admin/approvals/AP1/approve", {}, true]);
});

test("the words exist in English, French and Swedish, the French ones as in the pictures", () => {
  const FR: Record<string, string> = {
    "Approvals": "Approbations", "Asked by": "Demandé par", "Who pays": "Qui paie", "If you approve": "Si vous approuvez",
    "Earlier requests, same person": "Demandes précédentes, même personne", "Rejected by": "Refusé par", "Reason for the refusal": "Motif du refus",
    "A second admin must approve. You asked for this change.": "Un second administrateur doit approuver. Vous avez demandé cette modification.",
    "The driver pays": "Le chauffeur paie", "Movera pays": "Movera paie",
  };
  for (const [key, words] of Object.entries(FR)) {
    assert.ok(key in en, key);
    assert.equal((fr as Record<string, string>)[key], words);
    assert.ok((sv as Record<string, string>)[key]);
  }
  // The demo's line has the same form as on the page of the cleaning claims.
  const DEMO = "Live data only: sign in to the Movera server to see the ";
  assert.equal((sv as Record<string, string>)[`${DEMO}approvals.`], (sv as Record<string, string>)[`${DEMO}claims.`]!.replace("begäranden", "godkännandena"));
});
