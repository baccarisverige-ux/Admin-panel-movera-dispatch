import { test } from "node:test";
import assert from "node:assert/strict";
import { companyLeft, payeeOf } from "./companyPay.ts";

/**
 * L-COMPANY-PAY release 1, admin half (contracts 0.18.254 D's text, companyPay.admin / payee / leftDriver; leading 07:02):
 * Payout.payee { kind: driver | company, fleetId?, name } is optional (absent = an older server = the driver's own payout).
 */
const base = { payoutId: "PY1", driverId: "D1001", driverName: "Anna Berg", status: "pending" };

test("payeeOf: absent or kind driver = the driver; kind company = the company (its name)", () => {
  assert.deepEqual(payeeOf(base), { kind: "driver", name: "Anna Berg" });
  assert.deepEqual(payeeOf({ ...base, payee: { kind: "driver", name: "Anna Berg" } }), { kind: "driver", name: "Anna Berg" });
  assert.deepEqual(payeeOf({ ...base, payee: { kind: "company", fleetId: "F1", name: "Taxi Nord AB" } }), { kind: "company", fleetId: "F1", name: "Taxi Nord AB" });
  // A wrong shape is read as today's driver payout, never as a company.
  assert.deepEqual(payeeOf({ ...base, payee: { kind: "bank" } as never }), { kind: "driver", name: "Anna Berg" });
  assert.deepEqual(payeeOf({ payoutId: "PY2", driverId: "D9", status: "pending" }), { kind: "driver", name: "D9" });
});

test("companyLeft (leftDriver): a company payout of a driver who is no longer an approved member of that company", () => {
  const company = { ...base, payee: { kind: "company" as const, fleetId: "F1", name: "Taxi Nord AB" } };
  const member = { driverId: "D1001", fleet: { fleetId: "F1", status: "approved" } };
  assert.equal(companyLeft(company, member), null);
  assert.equal(companyLeft(company, { driverId: "D1001", fleet: { fleetId: "F2", status: "approved" } }), "Taxi Nord AB");
  assert.equal(companyLeft(company, { driverId: "D1001" }), "Taxi Nord AB");
  assert.equal(companyLeft(company, { driverId: "D1001", fleet: { fleetId: "F1", status: "removed" } }), "Taxi Nord AB");
  // Unknown driver (not in the list): the admin cannot tell; the server's 400 reason_required asks then.
  assert.equal(companyLeft(company, undefined), null);
  // A driver's own payout is never a company payout.
  assert.equal(companyLeft(base, { driverId: "D1001" }), null);
  assert.equal(companyLeft({ ...company, status: "paid" }, { driverId: "D1001" }), null);
});
