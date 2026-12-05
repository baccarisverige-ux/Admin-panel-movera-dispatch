/**
 * v0.18.202 (contract.json#driverNoticeGroups.preferredAreaNotice.setting; Fable 2026-12-05): Dispatch › Reservations
 * "Notify drivers with no favourite areas" = DriverAppConfig.reservations.noticeWithoutPreferredAreas, per zone,
 * default ON (the old behaviour) so the deploy changes nothing until the owner turns it off. Both values tested.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appConfigState, driverAppConfig } from "../config/appConfigs.ts";
import { liveRules, publish } from "../dispatch/rules.ts";
import { BOOKING_WINDOW_DEFAULT, completeBookingWindow } from "../dispatch/rules/model.ts";
import { reservationOfDriverDoc } from "./dispatchDoc.ts";

const C = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8"));
const NOW = "2026-12-05T10:00:00Z";
const value = (doc: Record<string, unknown>) => (doc["reservations"] as Record<string, unknown>)["noticeWithoutPreferredAreas"];

test("default ON, as the contract; a bad value keeps the default", () => {
  assert.equal(C.configDefaults.reservations.noticeWithoutPreferredAreas, true);
  assert.equal(BOOKING_WINDOW_DEFAULT.noticeWithoutPreferredAreas, true);
  assert.equal(completeBookingWindow({}).noticeWithoutPreferredAreas, true);
  assert.equal(completeBookingWindow({ noticeWithoutPreferredAreas: false }).noticeWithoutPreferredAreas, false);
  assert.equal(completeBookingWindow({ noticeWithoutPreferredAreas: "no" }).noticeWithoutPreferredAreas, true);
});

test("published in DriverAppConfig.reservations, both values, that zone only; read back from the document", () => {
  const base = appConfigState({ now: NOW });
  for (const zoneId of ["Z001", "FR-PC"]) assert.equal(value(driverAppConfig(zoneId, base)), true, zoneId);
  const zone = liveRules(base.dispatch, "Z001");
  const off = { ...zone, reservation: { ...zone.reservation, booking: { ...zone.reservation.booking, noticeWithoutPreferredAreas: false } } };
  const published = publish(base.dispatch, { Z001: off }, {}, ["Z001"], "nora", "2026-12-05T09:30:00.000Z", "");
  assert.ok(!published.error, published.error ?? "");
  assert.equal(value(driverAppConfig("Z001", { ...base, dispatch: published.book })), false);
  assert.equal(value(driverAppConfig("FR-PC", { ...base, dispatch: published.book })), true, "only that zone");
  assert.equal(reservationOfDriverDoc({ noticeWithoutPreferredAreas: false }, zone.reservation, zone).booking.noticeWithoutPreferredAreas, false);
  assert.equal(reservationOfDriverDoc({ noticeWithoutPreferredAreas: true }, zone.reservation, zone).booking.noticeWithoutPreferredAreas, true);
});

test("Dispatch › Reservations shows the switch", () => {
  const page = readFileSync(new URL("../dispatch/ReservationSettings.tsx", import.meta.url), "utf8");
  assert.match(page, /noticeWithoutPreferredAreas/);
  assert.match(page, /Notify drivers with no favourite areas/);
});
