import { test } from "node:test";
import assert from "node:assert/strict";
import type { LiveClient } from "./session.ts";
import { ApiError } from "../api/httpClient.ts";
import { loadWorkEmail, workEmailOf, workEmailPath, workEmailRow } from "./workEmail.ts";
import { setLanguage } from "../i18n/index.ts";
import { enC92WorkEmail } from "../i18n/en/c92-work-email.ts";
import { svC92WorkEmail } from "../i18n/sv/c92-work-email.ts";
import { frC92WorkEmail } from "../i18n/fr/c92-work-email.ts";

/**
 * Payment screens D-5 (owner pictures 9a–9g), admin area c92: the rider's Business work e-mail for receipts, read only on
 * the rider page, from GET /admin/riders/:riderId/business-receipt-email. The address is shown exactly as the server
 * sends it (masked or full); the admin never unmasks it. An older server (route missing), a 403 or any error hides the
 * row: the rider page never waits for it and never breaks.
 */
const client = (answer: () => unknown) => ({ json: async (path: string) => { calls.push(path); return answer(); } }) as unknown as LiveClient;
const calls: string[] = [];

test("c92: the path is the rider's, id encoded", () => {
  assert.equal(workEmailPath("rdr 1/x"), "/admin/riders/rdr%201%2Fx/business-receipt-email");
});

test("c92: the server's answer is read as is; junk is nothing", () => {
  assert.deepEqual(workEmailOf({ riderId: "rdr_1", status: "verified", email: "a•••@company.se", verifiedAt: "2026-12-16T12:00:00Z", sensitiveMasked: true }), { status: "verified", email: "a•••@company.se", verifiedAt: "2026-12-16T12:00:00Z" });
  assert.deepEqual(workEmailOf({ riderId: "rdr_1", status: "none", email: null, verifiedAt: null }), { status: "none", email: null, verifiedAt: null });
  assert.equal(workEmailOf(null), null);
  assert.equal(workEmailOf({ status: "maybe" }), null);
  assert.equal(workEmailOf({ status: "verified", email: 5 }), null);
});

test("c92: the row: Verified with the address as sent (masked stays masked), or Not verified", () => {
  setLanguage("en");
  assert.deepEqual(workEmailRow({ status: "verified", email: "a•••@company.se", verifiedAt: "2026-12-16T12:00:00Z" }), { label: "Work e-mail", value: "a•••@company.se", badge: "Verified", verified: true });
  assert.deepEqual(workEmailRow({ status: "verified", email: "anna@company.se", verifiedAt: "2026-12-16T12:00:00Z" }), { label: "Work e-mail", value: "anna@company.se", badge: "Verified", verified: true });
  assert.deepEqual(workEmailRow({ status: "none", email: null, verifiedAt: null }), { label: "Work e-mail", value: null, badge: "Not verified", verified: false });
});

test("c92: loadWorkEmail reads once; a missing route (older server), a 403 or any error is null (row hidden)", async () => {
  calls.length = 0;
  assert.deepEqual(await loadWorkEmail(client(() => ({ status: "none", email: null, verifiedAt: null })), "rdr_1"), { status: "none", email: null, verifiedAt: null });
  assert.deepEqual(calls, ["/admin/riders/rdr_1/business-receipt-email"]);
  for (const status of [404, 403, 500]) {
    const failing = client(() => { throw new ApiError(status, "x"); });
    assert.equal(await loadWorkEmail(failing, "rdr_1"), null);
  }
  assert.equal(await loadWorkEmail(client(() => { throw new TypeError("Failed to fetch"); }), "rdr_1"), null);
});

test("c92: the texts exist in en, sv and fr", () => {
  for (const dict of [enC92WorkEmail, svC92WorkEmail, frC92WorkEmail]) assert.deepEqual(Object.keys(dict), ["Work e-mail"]);
  assert.equal(svC92WorkEmail["Work e-mail"], "Jobbmejl");
  assert.equal(frC92WorkEmail["Work e-mail"], "E-mail professionnel");
});
