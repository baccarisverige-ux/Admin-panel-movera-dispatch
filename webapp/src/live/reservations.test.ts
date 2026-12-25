import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inView, needsAttention, reservationActions, reservationCall, reservationState, RESERVATIONS_PATH, reservationsPath, sortReservations, type ServerReservation } from "./reservations.ts";

// v0.18.17 Book later (owner 2026-11-03): Admin › Reservations reads the server (before: a browser-only book, empty on
// live) and its buttons call the server's commands.
const trip = (over: Partial<ServerReservation> = {}): ServerReservation => ({ tripId: "trp_1", status: "requested", version: 4, kind: "scheduled", zoneId: "Z001", categoryId: "economy", scheduledAt: "2026-11-05T08:00:00Z", reservation: { mode: "list", dispatchAt: "2026-11-05T07:40:00Z", freeChangeUntil: "2026-11-05T07:00:00Z", noDriver: false }, ...over });

test("the list reads the server's booked rides", () => {
  assert.equal(RESERVATIONS_PATH, "/admin/trips?kind=scheduled&limit=200");
});

// Q132 round 3 (CI fix, live-zone.spec.ts "reservations"): the alert bar no longer reads trips on live, so the page's
// own read names the country / zones picked in the top bar, and sends nothing when the scope allows nothing.
test("Q132 R3: the page's own booked-rides read names the country and zones of the top bar", () => {
  assert.equal(reservationsPath({ params: [["country", "SE"]], denied: false }), "/admin/trips?kind=scheduled&limit=200&country=SE");
  assert.equal(reservationsPath({ params: [["country", "FR"]], denied: false }), "/admin/trips?kind=scheduled&limit=200&country=FR");
  assert.equal(reservationsPath({ params: [["zoneId", "FR-PC"]], denied: false }), "/admin/trips?kind=scheduled&limit=200&zoneId=FR-PC");
  assert.equal(decodeURIComponent(reservationsPath({ params: [["zoneIds", "Z001,Z002"]], denied: false })!), "/admin/trips?kind=scheduled&limit=200&zoneIds=Z001,Z002");
  assert.equal(reservationsPath({ params: [], denied: false }), RESERVATIONS_PATH);
  assert.equal(reservationsPath({ params: [], denied: true }), null);
});

test("state words and buttons follow the server status", () => {
  assert.equal(reservationState(trip()), "In Scheduled rides");
  assert.deepEqual(reservationActions(trip()), ["dispatchNow", "assign", "offer", "raise", "contact", "cancel", "open"]);
  assert.equal(reservationState(trip({ status: "accepted" })), "Driver holds it");
  assert.deepEqual(reservationActions(trip({ status: "accepted" })), ["unassign", "noShow", "contact", "cancel", "open"]);
  assert.deepEqual(reservationActions(trip({ status: "searching" })), ["assign", "offer", "raise", "contact", "cancel", "open"]);
  assert.deepEqual(reservationActions(trip({ status: "cancelled_by_rider" })), ["open"]);
  assert.equal(reservationState(trip({ status: "expired" })), "No driver found");
});

// Supervisor S7 R1–R3 (2026-11-07): from driver_to_pickup on, and for failed, the row says the contract's status words
// (contract.json#statusWords.families.tripStatus), and those rides are in a view besides All.
test("R1-R3: contract status words from driver_to_pickup on and for failed; on-board in Assigned, failed in Failed", () => {
  const words = (JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as { statusWords: { families: { tripStatus: Record<string, { en: string }> } } }).statusWords.families.tripStatus;
  for (const status of ["driver_to_pickup", "arrived", "rider_onboard", "in_trip", "approaching_dropoff", "failed"]) {
    assert.equal(reservationState(trip({ status })), words[status]!.en, status);
  }
  assert.notEqual(reservationState(trip({ status: "in_trip" })), "On the way");
  assert.notEqual(reservationState(trip({ status: "failed" })), "Cancelled");
  for (const status of ["rider_onboard", "in_trip", "approaching_dropoff"]) assert.equal(inView(trip({ status }), "assigned"), true, status);
  assert.equal(inView(trip({ status: "failed" }), "failed"), true);
  assert.equal(inView(trip({ status: "failed" }), "cancelled"), false);
  assert.equal(reservationState(trip({ status: "cancelled_by_rider" })), "Cancelled");
  assert.equal(reservationState(trip({ status: "accepted" })), "Driver holds it");
});

test("needs attention = the server's no-driver flag while nobody has it (owner Q3)", () => {
  assert.equal(needsAttention(trip({ status: "searching", reservation: { ...trip().reservation!, noDriver: true } })), true);
  assert.equal(needsAttention(trip({ status: "accepted", reservation: { ...trip().reservation!, noDriver: true } })), false);
  assert.equal(inView(trip({ status: "searching", reservation: { ...trip().reservation!, noDriver: true } }), "warning"), true);
  assert.equal(inView(trip({ status: "accepted" }), "assigned"), true);
  assert.equal(inView(trip({ status: "expired" }), "cancelled"), true);
});

test("each button is the server's call, with the version and the admin's reason", () => {
  assert.deepEqual(reservationCall("dispatchNow", trip()), { path: "/admin/trips/trp_1/reservation/dispatch-now", body: { expectedVersion: 4 } });
  assert.deepEqual(reservationCall("unassign", trip({ status: "accepted" }), { reason: " Driver ill " }), { path: "/admin/trips/trp_1/reservation/unassign", body: { expectedVersion: 4, reason: "Driver ill" } });
  assert.throws(() => reservationCall("unassign", trip(), {}), /why/);
  assert.deepEqual(reservationCall("assign", trip(), { driverId: "drv_9" }), { path: "/admin/trips/trp_1/assign", body: { expectedVersion: 4, driverId: "drv_9", approvalAware: true } });
  assert.deepEqual(reservationCall("cancel", trip(), { reason: "Rider asked" }), { path: "/admin/trips/trp_1/cancel", body: { expectedVersion: 4, reasonCode: "admin_other", note: "Rider asked", approvalAware: true } });
});

test("soonest pickup first, ended rides last", () => {
  const rows = sortReservations([trip({ tripId: "c", status: "completed", scheduledAt: "2026-11-01T08:00:00Z" }), trip({ tripId: "b", scheduledAt: "2026-11-06T08:00:00Z" }), trip({ tripId: "a" })]);
  assert.deepEqual(rows.map((r) => r.tripId), ["a", "b", "c"]);
});

test("owner BL-Q6/Q7: the keep question and the overdue alert show", async () => {
  const { isOverdue } = await import("./reservations.ts");
  assert.equal(reservationState(trip({ status: "accepted", reservation: { ...trip().reservation!, changeAsk: { until: "x", previousAt: "y" } } })), "Driver asked to keep the new time");
  assert.equal(isOverdue(trip({ status: "searching", reservation: { ...trip().reservation!, overdue: true } })), true);
  assert.equal(isOverdue(trip({ status: "accepted", reservation: { ...trip().reservation!, overdue: true } })), false);
});

test("checker: every demo action the server can do works on live (offer, raise, no-show, contact) and the not-started alert", async () => {
  const { notStarted } = await import("./reservations.ts");
  assert.deepEqual(reservationCall("offer", trip(), { driverId: "drv_1, drv_2" }), { path: "/admin/trips/trp_1/radar-group", body: { expectedVersion: 4, driverIds: ["drv_1", "drv_2"], approvalAware: true } });
  assert.deepEqual(reservationCall("raise", trip({ fare: { amountMinor: 24200, currency: "EUR" } }), { amountMinor: 500 }), { path: "/admin/trips/trp_1/driver-bonus", body: { approvalAware: true, expectedVersion: 4, amount: { amountMinor: 500, currency: "EUR" } } });
  assert.throws(() => reservationCall("raise", trip(), {}), /how much/);
  assert.deepEqual(reservationCall("noShow", trip({ status: "arrived" }), { reason: "Not there" }), { path: "/admin/trips/trp_1/no-show", body: { expectedVersion: 4, note: "Not there" } });
  assert.deepEqual(reservationCall("contact", trip(), { reason: "Called rider" }), { path: "/admin/trips/trp_1/notes", body: { text: "Called rider" } });
  assert.equal(notStarted(trip({ status: "accepted", reservation: { ...trip().reservation!, notStarted: true } })), true);
});

test("raise without a fare on the row uses the zone's money (FR euro, TN dinar)", () => {
  assert.equal((reservationCall("raise", trip({ zoneId: "FR-PC", fare: undefined }), { amountMinor: 500 }).body.amount as { currency: string }).currency, "EUR");
  assert.equal((reservationCall("raise", trip({ zoneId: "TN-TC", fare: undefined }), { amountMinor: 500 }).body.amount as { currency: string }).currency, "TND");
});

// Supervisor S7 R4 (2026-11-07): the server refuses a booked ride's no-show before the pickup time + the trip's no-show
// wait (contract bookLater.liveFixes.noShowTime, 409 no_show_too_early); the admin must not offer it earlier.
test("R4 Reservations: Mark no-show only from the pickup time + the trip's no-show wait", async () => {
  const { bookedNoShowDue } = await import("./reservations.ts");
  const at = Date.parse("2099-01-01T08:00:00Z");
  const held = trip({ status: "accepted", scheduledAt: "2099-01-01T08:00:00Z", terms: { noShowAfterMin: 5 } });
  assert.ok(!reservationActions(held, Date.parse("2026-11-07T10:00:00Z")).includes("noShow"), "a ride due in 2099 offers no-show");
  assert.ok(!reservationActions(held, at + 4 * 60_000).includes("noShow"), "inside the wait");
  assert.ok(reservationActions(held, at + 5 * 60_000).includes("noShow"), "pickup + wait reached");
  assert.ok(reservationActions(trip({ status: "arrived", scheduledAt: "2099-01-01T08:00:00Z" }), at).includes("noShow"), "no terms: from the pickup time");
  assert.equal(bookedNoShowDue("2099-01-01T08:00:00Z", 5, at + 299_999), false);
  assert.equal(bookedNoShowDue("2099-01-01T08:00:00Z", 5, at + 300_000), true);
});

test("R4 trip page: a booked ride's no-show is blocked before pickup + wait, with the server's words", async () => {
  const { noShowBlock } = await import("../trips/present.ts");
  const at = Date.parse("2099-01-01T08:00:00Z");
  const words = "A booked ride can be marked a no-show only after its pickup time and the waiting time.";
  assert.equal(noShowBlock("accepted", { kind: "scheduled", pickupAt: "2099-01-01T08:00:00Z", noShowAfterMin: 5 }, Date.parse("2026-11-07T10:00:00Z")), words);
  assert.equal(noShowBlock("accepted", { kind: "scheduled", pickupAt: "2099-01-01T08:00:00Z", noShowAfterMin: 5 }, at + 300_000), null);
  assert.equal(noShowBlock("arrived", { kind: "live", pickupAt: undefined, noShowAfterMin: 5 }, at), null, "live rides keep their rule");
  assert.equal(noShowBlock("arrived"), null);
  assert.match(noShowBlock("in_trip") ?? "", /before the rider is in the car/);
});

// v0.18.51 §73 (contract #90, server #131): after the driver's Arrived the server's Waiting.noShowAt decides, i.e. the
// later of arrival and pickup time + the wait. A driver who arrives late (08:07 for 08:00, wait 5) → 08:12, not 08:05.
test("R4 + §73: once the driver arrived, Mark no-show follows the server's waiting.noShowAt", async () => {
  const { noShowBlock } = await import("../trips/present.ts");
  const pickup = "2099-01-01T08:00:00Z";
  const noShowAt = "2099-01-01T08:12:00Z";
  const at = (hhmm: string) => Date.parse(`2099-01-01T${hhmm}:00Z`);
  const late = trip({ status: "arrived", scheduledAt: pickup, terms: { noShowAfterMin: 5 }, waiting: { noShowAt } });
  assert.ok(!reservationActions(late, at("08:06")).includes("noShow"), "pickup + wait passed, but the server's noShowAt is 08:12");
  assert.ok(reservationActions(late, at("08:12")).includes("noShow"));
  assert.notEqual(noShowBlock("arrived", { kind: "scheduled", pickupAt: pickup, noShowAfterMin: 5, noShowAt }, at("08:06")), null);
  assert.equal(noShowBlock("arrived", { kind: "scheduled", pickupAt: pickup, noShowAfterMin: 5, noShowAt }, at("08:12")), null);
  assert.equal(noShowBlock("accepted", { kind: "scheduled", pickupAt: pickup, noShowAfterMin: 5, noShowAt: null }, at("08:05")), null, "before arrival: pickup + wait");
});
