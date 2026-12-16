/**
 * v0.18.226 (contract.json#documentNumbers, P1d, owner 2026-12-16): the admin types the licence number when he approves a
 * licence document (taxi_traffic_permit, vtc_register_certificate) and ticks "matches the document" for the org number
 * (company_registration) and the plate (vehicle_registration). Rule 36: written before the code.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { contractJson } from "../contract/load.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import {
  NUMBER_ERROR_REASONS,
  TODO_KINDS,
  approveBlocked,
  checkFor,
  checksFromError,
  numberChipFor,
  numberFieldFor,
  numbersBody,
  prefillLicence,
  reasonValid,
  todoKindLabel,
  type ChecksState,
  type NumberCheck,
} from "./documentNumbers.ts";
import { errorText } from "./format.ts";

const contract = contractJson<{ documentNumbers: { types: Record<string, string[]> } }>("contract.json");
const check = (over: Partial<NumberCheck>): NumberCheck => ({ documentId: "doc1", documentType: "company_registration", documentStatus: "in_review", field: "orgNumber", state: "missing", ...over });
const ready = (...items: NumberCheck[]): ChecksState => ({ kind: "ready", items });

test("which field a document type needs: the contract's lists, nothing else", () => {
  assert.deepEqual(contract.documentNumbers.types, { licenceNumber: ["taxi_traffic_permit", "vtc_register_certificate"], orgNumber: ["company_registration"], plate: ["vehicle_registration"] });
  for (const [field, types] of Object.entries(contract.documentNumbers.types)) for (const type of types) assert.equal(numberFieldFor(type), field);
  for (const type of ["insurance", "driving_license", "bank_statement", "rc_pro_insurance", "profile_photo"]) assert.equal(numberFieldFor(type), null);
});

test("Approve of a licence document: blocked until a non-blank number is typed; the typed text is sent (not trimmed away)", () => {
  const checks = ready(check({ documentType: "taxi_traffic_permit", field: "licenceNumber", state: "missing" }));
  assert.equal(approveBlocked("taxi_traffic_permit", checks, { licenceNumber: "", ticked: false }), true);
  assert.equal(approveBlocked("taxi_traffic_permit", checks, { licenceNumber: "   ", ticked: false }), true);
  assert.equal(approveBlocked("taxi_traffic_permit", checks, { licenceNumber: "tt 123", ticked: false }), false);
  assert.deepEqual(numbersBody("taxi_traffic_permit", checks, { licenceNumber: " tt 123 ", ticked: false }), { licenceNumber: " tt 123 " });
  assert.deepEqual(numbersBody("vtc_register_certificate", checks, { licenceNumber: "EVTC1", ticked: false }), { licenceNumber: "EVTC1" });
});

test("Approve of a company / car registration: blocked until ticked; sends exactly the value shown by the checks answer", () => {
  const org = ready(check({ documentId: "k1", value: "556611-2222" }));
  assert.equal(approveBlocked("company_registration", org, { licenceNumber: "", ticked: false }, "k1"), true);
  assert.equal(approveBlocked("company_registration", org, { licenceNumber: "", ticked: true }, "k1"), false);
  assert.deepEqual(numbersBody("company_registration", org, { licenceNumber: "", ticked: true }, "k1"), { confirm: { orgNumber: "556611-2222" } });
  const plate = ready(check({ documentId: "r1", documentType: "vehicle_registration", field: "plate", value: "ABC 123" }));
  assert.equal(approveBlocked("vehicle_registration", plate, { licenceNumber: "", ticked: false }, "r1"), true);
  assert.deepEqual(numbersBody("vehicle_registration", plate, { licenceNumber: "", ticked: true }, "r1"), { confirm: { plate: "ABC 123" } });
  // No value to tick against (empty stored value or no check for this document): blocked, nothing invented.
  assert.equal(approveBlocked("company_registration", ready(check({ documentId: "k1", value: "" })), { licenceNumber: "", ticked: true }, "k1"), true);
  assert.equal(approveBlocked("company_registration", ready(), { licenceNumber: "", ticked: true }, "k1"), true);
});

test("checks call: loading or failed blocks Approve of the four types; 404 operation_not_enabled (old server) = today's dialog", () => {
  assert.equal(approveBlocked("company_registration", { kind: "loading" }, { licenceNumber: "", ticked: true }), true);
  const failed = checksFromError(new ApiError(500, "boom", { code: "internal" }));
  assert.equal(failed.kind, "failed");
  assert.equal(approveBlocked("taxi_traffic_permit", failed, { licenceNumber: "TT 1", ticked: false }), true);
  const old = checksFromError(new ApiError(404, "This operation is not enabled on this server.", { code: "not_found", reason: "operation_not_enabled" }));
  assert.deepEqual(old, { kind: "off" });
  for (const type of ["taxi_traffic_permit", "company_registration", "vehicle_registration"]) {
    assert.equal(approveBlocked(type, old, { licenceNumber: "", ticked: false }), false, type);
    assert.deepEqual(numbersBody(type, old, { licenceNumber: "", ticked: false }), {}, type);
  }
  // Another 404 (the driver is gone) is a failure, not an old server.
  assert.equal(checksFromError(new ApiError(404, "No such driver.", { code: "not_found", reason: "driver_not_found" })).kind, "failed");
  // Other types never wait for the checks.
  assert.equal(approveBlocked("insurance", { kind: "loading" }, { licenceNumber: "", ticked: false }), false);
  assert.deepEqual(numbersBody("insurance", ready(), { licenceNumber: "x", ticked: true }), {});
});

test("prefill: the stored licence number when the company has one (renewal, re-upload); else empty", () => {
  assert.equal(prefillLicence(ready(check({ documentType: "taxi_traffic_permit", field: "licenceNumber", state: "confirmed", value: "TT 1" })), "taxi_traffic_permit"), "TT 1");
  assert.equal(prefillLicence(ready(check({ documentType: "taxi_traffic_permit", field: "licenceNumber", state: "missing" })), "taxi_traffic_permit"), "");
  assert.equal(prefillLicence({ kind: "off" }, "taxi_traffic_permit"), "");
  assert.equal(checkFor(ready(check({ documentId: "a" }), check({ documentId: "b", value: "X" })), "company_registration", "b")?.value, "X");
});

test("row chips: confirmed = neutral 'Number checked'; stale tick = red; approved_before = nothing; licence missing on an approved document = red", () => {
  assert.deepEqual(numberChipFor(check({ state: "confirmed", documentStatus: "approved" })), { text: "Number checked", tone: "neutral" });
  assert.deepEqual(numberChipFor(check({ state: "not_confirmed", documentStatus: "approved" })), { text: "Org number changed", tone: "red" });
  assert.deepEqual(numberChipFor(check({ field: "plate", documentType: "vehicle_registration", state: "not_confirmed", documentStatus: "approved" })), { text: "Plate changed", tone: "red" });
  assert.equal(numberChipFor(check({ state: "approved_before", documentStatus: "approved" })), null);
  assert.deepEqual(numberChipFor(check({ field: "licenceNumber", documentType: "taxi_traffic_permit", state: "missing", documentStatus: "approved" })), { text: "Licence number missing", tone: "red", addLicence: true });
  // Not approved yet: the number is asked at Approve, no line.
  assert.equal(numberChipFor(check({ field: "licenceNumber", documentType: "taxi_traffic_permit", state: "missing", documentStatus: "in_review" })), null);
  assert.equal(numberChipFor(check({ state: "missing", documentStatus: "in_review" })), null);
  assert.deepEqual(numberChipFor(check({ field: "licenceNumber", documentType: "taxi_traffic_permit", state: "confirmed", documentStatus: "approved", value: "TT 1" })), { text: "Number checked", tone: "neutral" });
});

test("reason of the licence number edit: 3 to 300 characters after trim", () => {
  assert.equal(reasonValid("ab"), false);
  assert.equal(reasonValid("   abc  "), true);
  assert.equal(reasonValid("x".repeat(300)), true);
  assert.equal(reasonValid("x".repeat(301)), false);
});

test("the to-do kinds and their labels", () => {
  assert.deepEqual([...TODO_KINDS], ["licence_number_missing", "org_number_not_confirmed", "plate_not_confirmed"]);
  assert.deepEqual(TODO_KINDS.map(todoKindLabel), ["Licence number missing", "Org number changed", "Plate changed"]);
});

test("errorText: the 10 new reasons in plain words, never the number", () => {
  assert.equal(NUMBER_ERROR_REASONS.length, 10);
  const texts = new Set<string>();
  for (const reason of NUMBER_ERROR_REASONS) {
    const status = reason.endsWith("_required") || reason === "invalid_licence_number" ? 400 : reason === "vehicle_not_found" ? 404 : 409;
    const text = errorText(new ApiError(status, `server text ${reason}`, { reason }));
    assert.ok(!text.startsWith("server text"), reason);
    texts.add(text);
  }
  assert.equal(texts.size, 10);
  assert.equal(errorText(new ApiError(409, "x", { code: "conflict", reason: "org_number_changed" })), "The org number changed since the page was loaded. Check it again.");
});

test("every new text exists in en, sv and fr", () => {
  const source = readFileSync(new URL("../i18n/en/c97-document-numbers.ts", import.meta.url), "utf8");
  const keys = [...source.matchAll(/^ {2}"(.+?)": /gm)].map((m) => m[1]!);
  assert.ok(keys.length >= 25, String(keys.length));
  for (const key of keys) {
    for (const [name, dict] of [["en", en], ["sv", sv], ["fr", fr]] as const) assert.ok(typeof (dict as Record<string, string>)[key] === "string" && (dict as Record<string, string>)[key]!.length > 0, `${name}: ${key}`);
  }
  assert.notEqual((sv as Record<string, string>)["Matches the document"], "Matches the document");
  assert.notEqual((fr as Record<string, string>)["Matches the document"], "Matches the document");
});
