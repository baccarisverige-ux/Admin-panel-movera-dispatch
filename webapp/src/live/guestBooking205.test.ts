import assert from "node:assert/strict";
import test from "node:test";
import { dispatchDocumentOf, rulesOfDispatch, type Doc } from "./configDocs.ts";
import { zoneDefault } from "../dispatch/rules.ts";
import { changeLines } from "../dispatch/rules/changes.ts";
import { tripRecord, ratingRecord } from "./liveAdminApi.ts";
import { chatRowOf, chatRowLabel } from "./adminChats.ts";
import { liveReviewsOf } from "../growth/reviews.ts";
import { reportExport } from "../reports/ops.ts";
import { toCsv } from "../reports/csv.ts";
import { GUEST_BOOKING_DEFAULT, GUEST_BOOKING_HELP, guestBookingOf, guestLine, riderCellText, searchMatchText, GUEST_RIDE } from "../dispatch/rules/guestBooking.ts";
import { DISPATCH_ZONE_INFO } from "../ui/settingInfo/dispatchZone.ts";
import { en } from "../i18n/en.ts";
import { sv } from "../i18n/sv.ts";
import { fr } from "../i18n/fr.ts";
import type { Trip } from "./types.ts";

/**
 * v0.18.205 (contract.json#guestBooking; Fable guest booking admin step): "For <guest>" beside the account holder on the
 * ride list, ride detail, ratings; the chat list's guest-ride marker; which name the search matched; the per-zone
 * "Book for someone else" switch (default on). Rule 36: fails on main.
 */
const trip = (extra: Partial<Trip> = {}): Trip => ({
  tripId: "T9001", status: "accepted", version: 3, kind: "live", createdAt: "2026-12-05T10:00:00Z", updatedAt: "2026-12-05T10:00:00Z",
  riderId: "R901", zoneId: "Z001", categoryId: "economy", pickup: { lat: 59.33, lng: 18.06 }, dropoff: { lat: 59.31, lng: 18.07 }, stops: [],
  fare: { amountMinor: 21700, currency: "SEK" }, fareLines: [], paymentMethod: "cash", ratingStatus: "not_requested", pinRequired: false, ...extra,
} as unknown as Trip);

test("ride list and detail: a guest ride carries the guest beside the holder; an ordinary ride nothing extra", () => {
  const g = tripRecord(trip({ guestName: "Zoë Quellwater" } as Partial<Trip>), { riderId: "R901", firstName: "Maria" } as never) as Record<string, unknown>;
  assert.equal(g["name"], "Maria");
  assert.equal(g["guestName"], "Zoë Quellwater");
  assert.equal(guestLine("Zoë Quellwater"), "For Zoë Quellwater");
  assert.equal(riderCellText("Maria", "Zoë Quellwater"), "Maria · For Zoë Quellwater");
  const plain = tripRecord(trip(), { riderId: "R901", firstName: "Maria" } as never) as Record<string, unknown>;
  assert.equal("guestName" in plain, false);
  assert.equal(guestLine(undefined), null);
  assert.equal(riderCellText("Maria", undefined), "Maria");
});

test("search: the row says which name matched", () => {
  const r = tripRecord(trip({ guestName: "Zoë", searchMatch: "guest_name" } as Partial<Trip>)) as Record<string, unknown>;
  assert.equal(r["searchMatch"], "guest_name");
  assert.equal(searchMatchText("guest_name"), "Matched the guest's name");
  assert.equal(searchMatchText("holder_name"), "Matched the rider's name");
  assert.equal(searchMatchText(undefined), null);
});

test("chat list: the holder stays; a guest ride is marked, without the name", () => {
  const row = chatRowOf({ tripId: "T9001", zoneId: "Z001", status: "accepted", riderFirstName: "Maria", driverFirstName: "Ali", messageCount: 2, lastMessageAt: "2026-12-05T10:00:00Z", lastFrom: "rider", guestRide: true } as never);
  assert.equal((row as { guestRide?: boolean }).guestRide, true);
  assert.match(chatRowLabel(row).title, /Maria/);
  assert.equal(GUEST_RIDE, "Guest ride");
  const plain = chatRowOf({ tripId: "T9002", zoneId: "Z001", status: "accepted", messageCount: 1, lastMessageAt: "2026-12-05T10:00:00Z", lastFrom: "rider" } as never);
  assert.equal("guestRide" in plain, false);
});

test("ratings: the rating stays with the holder; the guest is carried beside it", () => {
  const rec = ratingRecord({ tripId: "T9001", from: "driver", stars: 5, tags: [], at: "2026-12-05T10:00:00Z", riderId: "R901", riderName: "Maria", driverId: "D1", driverName: "Ali Omar", zoneId: "Z001", hidden: false, guestName: "Zoë Quellwater" } as never);
  const [review] = liveReviewsOf([rec]);
  assert.equal(review!.aboutName, "Maria");
  assert.equal((review as { guestName?: string }).guestName, "Zoë Quellwater");
});

test("setting: Book for someone else, per zone, default on from the contract; published only once set; read back", () => {
  assert.equal(GUEST_BOOKING_DEFAULT, true);
  assert.equal(guestBookingOf(zoneDefault("Z001")), true);
  assert.equal((dispatchDocumentOf(zoneDefault("Z001"), "Z001", null) as Doc)["guestBooking"], undefined);
  const off = { ...zoneDefault("Z001"), guestBooking: { on: false } };
  const doc = dispatchDocumentOf(off, "Z001", null) as Doc;
  assert.deepEqual(doc["guestBooking"], { on: false });
  assert.deepEqual(rulesOfDispatch(doc, null, zoneDefault("Z001")).guestBooking, { on: false });
  assert.equal(rulesOfDispatch({ ...doc, guestBooking: { on: "x" } }, null, zoneDefault("Z001")).guestBooking, undefined);
  assert.ok(changeLines(zoneDefault("Z001"), off).some((line) => line.includes("Book for someone else")));
  assert.ok(DISPATCH_ZONE_INFO["dispatch.zone.guestBooking"]);
  assert.match(GUEST_BOOKING_HELP, /someone else/);
});

test("texts in sv, en and fr", () => {
  for (const key of ["Book for someone else", GUEST_BOOKING_HELP, "For {0}", "Guest ride", "Matched the guest's name", "Matched the rider's name", "Receipt shows: For {0}"]) {
    assert.equal((en as Record<string, string>)[key], key, key);
    assert.ok((sv as Record<string, string>)[key] && (sv as Record<string, string>)[key] !== key, "sv " + key);
    assert.ok((fr as Record<string, string>)[key] && (fr as Record<string, string>)[key] !== key, "fr " + key);
  }
});

test("exports: the trip CSV has no personal details, so no guest name", () => {
  const rec = { ...tripRecord(trip({ guestName: "Zoë Quellwater" } as Partial<Trip>)), createdAt: new Date().toISOString() } as never;
  const out = reportExport({ draftRev: 0, jobs: [] }, [rec], { from: "2000-01-01", to: "2100-01-01", zone: "", status: "" }, "a1", "job1");
  assert.ok(out.book.jobs[0]);
  assert.doesNotMatch(out.book.jobs[0]!.csv, /Quellwater|Maria/);
  // The Trips table's own "Export CSV" (logged) exports what the table shows, the guest line included.
  assert.match(toCsv([["Rider"], [riderCellText("Maria", "Zoë Quellwater")]]), /Maria · For Zoë Quellwater/);
});
