/**
 * v0.18.226 (contract.json#documentNumbers, P1d, owner 2026-12-16 / 2026-12-17): the admin types the licence number when
 * he approves a licence document (taxi_traffic_permit, vtc_register_certificate), ticks "matches the document" for the
 * org number (company_registration), TYPES the plate (vehicle_registration), answers VAT ja / nej with the number (SE
 * tax_settings, FR company_registration) and types the address (company_registration). Rule 36: written before the code.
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
  EMPTY_NUMBERS,
  NUMBER_ERROR_REASONS,
  approveBlocked,
  checkFor,
  checksFromError,
  fieldsFor,
  fieldsOfType,
  isStaleValue,
  numberChipFor,
  numberFieldFor,
  numbersBody,
  prefillLicence,
  reasonValid,
  startInput,
  type ChecksState,
  type NumberCheck,
  type NumbersInput,
} from "./documentNumbers.ts";
import { errorText } from "./format.ts";

const contract = contractJson<{ documentNumbers: { types: Record<string, string[]>; fields: Record<string, Record<string, string[]> | string> } }>("contract.json");
const check = (over: Partial<NumberCheck>): NumberCheck => ({ documentId: "doc1", documentType: "company_registration", documentStatus: "in_review", field: "orgNumber", state: "missing", ...over });
const ready = (...items: NumberCheck[]): ChecksState => ({ kind: "ready", items });
const input = (over: Partial<NumbersInput> = {}): NumbersInput => ({ ...EMPTY_NUMBERS, ...over });

test("which fields a document type takes: the contract map (contract.json#documentNumbers.fields), nothing else", () => {
  assert.deepEqual(contract.documentNumbers.types, { licenceNumber: ["taxi_traffic_permit", "vtc_register_certificate"], orgNumber: ["company_registration"], plate: ["vehicle_registration"], vat: ["tax_settings", "company_registration"], address: ["company_registration"] });
  for (const [type, by] of Object.entries(contract.documentNumbers.fields)) {
    if (typeof by === "string") continue;
    const union = [...new Set(Object.values(by).flat())];
    assert.deepEqual(new Set(fieldsOfType(type)), new Set(union), type);
  }
  for (const type of ["insurance", "driving_license", "bank_statement", "rc_pro_insurance", "profile_photo"]) assert.deepEqual(fieldsOfType(type), [], type);
  assert.equal(numberFieldFor("vehicle_registration"), "plate");
  assert.equal(numberFieldFor("tax_settings"), "vat");
  assert.equal(numberFieldFor("insurance"), null);
});

test("the fields shown follow the server's checks: VAT on the FR Kbis only, the address on every Kbis, VAT on the SE F-skattsedel", () => {
  const fr = ready(check({ documentId: "k1", value: "732829320" }), check({ documentId: "k1", field: "address", state: "missing" }), check({ documentId: "k1", field: "vat", state: "missing" }));
  assert.deepEqual(fieldsFor("company_registration", fr, "k1"), ["orgNumber", "address", "vat"]);
  const se = ready(check({ documentId: "k1", value: "556036-0793" }), check({ documentId: "k1", field: "address", state: "recorded" }));
  assert.deepEqual(fieldsFor("company_registration", se, "k1"), ["orgNumber", "address"]);
  assert.deepEqual(fieldsFor("tax_settings", ready(check({ documentId: "t1", documentType: "tax_settings", field: "vat", state: "missing" })), "t1"), ["vat"]);
  // An FR account (no tax_settings check): nothing asked on that type.
  assert.deepEqual(fieldsFor("tax_settings", ready(), "t1"), []);
  // A server of 0.18.226 before P1d-2 (checks without vat / address): the Kbis asks only the tick, as before.
  assert.deepEqual(fieldsFor("company_registration", ready(check({ documentId: "k1", value: "1" })), "k1"), ["orgNumber"]);
  assert.deepEqual(fieldsFor("vehicle_registration", ready(), "r1"), ["plate"]);
  assert.deepEqual(fieldsFor("taxi_traffic_permit", ready(), "p1"), ["licenceNumber"]);
  assert.deepEqual(fieldsFor("company_registration", { kind: "off" }, "k1"), []);
});

test("Approve of a licence document: blocked until a non-blank number is typed; the typed text is sent (not trimmed away)", () => {
  const checks = ready(check({ documentType: "taxi_traffic_permit", field: "licenceNumber", state: "missing" }));
  assert.equal(approveBlocked("taxi_traffic_permit", checks, input()), true);
  assert.equal(approveBlocked("taxi_traffic_permit", checks, input({ licenceNumber: "   " })), true);
  assert.equal(approveBlocked("taxi_traffic_permit", checks, input({ licenceNumber: "tt 123" })), false);
  assert.deepEqual(numbersBody("taxi_traffic_permit", checks, input({ licenceNumber: " tt 123 " })), { licenceNumber: " tt 123 " });
  assert.deepEqual(numbersBody("vtc_register_certificate", checks, input({ licenceNumber: "EVTC1" })), { licenceNumber: "EVTC1" });
});

test("Approve of a company registration: the org tick sends exactly the value shown; no value to tick against = blocked", () => {
  const org = ready(check({ documentId: "k1", value: "556611-2222" }));
  assert.equal(approveBlocked("company_registration", org, input(), "k1"), true);
  assert.equal(approveBlocked("company_registration", org, input({ ticked: true }), "k1"), false);
  assert.deepEqual(numbersBody("company_registration", org, input({ ticked: true }), "k1"), { confirm: { orgNumber: "556611-2222" } });
  assert.equal(approveBlocked("company_registration", ready(check({ documentId: "k1", value: "" })), input({ ticked: true }), "k1"), true);
  assert.equal(approveBlocked("company_registration", ready(), input({ ticked: true }), "k1"), true);
});

test("Approve of a car registration: the plate is TYPED (the stored plate is never used or sent); blank = blocked", () => {
  const plate = ready(check({ documentId: "r1", documentType: "vehicle_registration", field: "plate", value: "ABC 123" }));
  assert.equal(approveBlocked("vehicle_registration", plate, input(), "r1"), true);
  assert.equal(approveBlocked("vehicle_registration", plate, input({ plate: "  " }), "r1"), true);
  assert.equal(approveBlocked("vehicle_registration", plate, input({ ticked: true }), "r1"), true, "a tick is not a plate");
  assert.equal(approveBlocked("vehicle_registration", plate, input({ plate: "abc123" }), "r1"), false);
  assert.deepEqual(numbersBody("vehicle_registration", plate, input({ plate: "abc123", ticked: true }), "r1"), { plate: "abc123" });
  assert.ok(!JSON.stringify(numbersBody("vehicle_registration", plate, input({ plate: "XYZ 9" }), "r1")).includes("ABC"));
});

test("VAT ja / nej: nothing chosen = blocked; nej sends registered false with NO number; ja needs the typed number", () => {
  const vat = ready(check({ documentId: "t1", documentType: "tax_settings", field: "vat", state: "missing" }));
  assert.equal(approveBlocked("tax_settings", vat, input(), "t1"), true);
  assert.equal(approveBlocked("tax_settings", vat, input({ vat: "no", vatNumber: "SE1" }), "t1"), false);
  assert.deepEqual(numbersBody("tax_settings", vat, input({ vat: "no", vatNumber: "SE1" }), "t1"), { vat: { registered: false } });
  assert.equal(approveBlocked("tax_settings", vat, input({ vat: "yes" }), "t1"), true);
  assert.equal(approveBlocked("tax_settings", vat, input({ vat: "yes", vatNumber: " " }), "t1"), true);
  assert.deepEqual(numbersBody("tax_settings", vat, input({ vat: "yes", vatNumber: "SE556036079301" }), "t1"), { vat: { registered: true, number: "SE556036079301" } });
});

test("FR Kbis in one approval: tick + address + VAT in one body; the address blank = blocked", () => {
  const kbis = ready(check({ documentId: "k1", value: "732 829 320" }), check({ documentId: "k1", field: "address", state: "recorded" }), check({ documentId: "k1", field: "vat", state: "missing" }));
  const full = input({ ticked: true, address: "2 avenue de Lyon", vat: "yes", vatNumber: "FR44732829320" });
  assert.equal(approveBlocked("company_registration", kbis, full, "k1"), false);
  assert.deepEqual(numbersBody("company_registration", kbis, full, "k1"), { confirm: { orgNumber: "732 829 320" }, address: "2 avenue de Lyon", vat: { registered: true, number: "FR44732829320" } });
  assert.equal(approveBlocked("company_registration", kbis, { ...full, address: "  " }, "k1"), true);
  assert.equal(approveBlocked("company_registration", kbis, { ...full, vat: "unset" }, "k1"), true);
  assert.equal(approveBlocked("company_registration", kbis, { ...full, ticked: false }, "k1"), true);
});

test("checks call: loading or failed blocks Approve of the number types; 404 operation_not_enabled (old server) = today's dialog", () => {
  assert.equal(approveBlocked("company_registration", { kind: "loading" }, input({ ticked: true })), true);
  assert.equal(approveBlocked("tax_settings", { kind: "loading" }, input({ vat: "no" })), true);
  const failed = checksFromError(new ApiError(500, "boom", { code: "internal" }));
  assert.equal(failed.kind, "failed");
  assert.equal(approveBlocked("taxi_traffic_permit", failed, input({ licenceNumber: "TT 1" })), true);
  const old = checksFromError(new ApiError(404, "This operation is not enabled on this server.", { code: "not_found", reason: "operation_not_enabled" }));
  assert.deepEqual(old, { kind: "off" });
  for (const type of ["taxi_traffic_permit", "company_registration", "vehicle_registration", "tax_settings"]) {
    assert.equal(approveBlocked(type, old, input()), false, type);
    assert.deepEqual(numbersBody(type, old, input({ plate: "X", vat: "yes", vatNumber: "Y", address: "Z", ticked: true })), {}, type);
  }
  assert.equal(checksFromError(new ApiError(404, "No such driver.", { code: "not_found", reason: "driver_not_found" })).kind, "failed");
  assert.equal(approveBlocked("insurance", { kind: "loading" }, input()), false);
  assert.deepEqual(numbersBody("insurance", ready(), input({ licenceNumber: "x", ticked: true, plate: "p" })), {});
});

test("prefill: the stored licence number (renewal); the stored company address; never the plate or the VAT", () => {
  assert.equal(prefillLicence(ready(check({ documentType: "taxi_traffic_permit", field: "licenceNumber", state: "confirmed", value: "TT 1" })), "taxi_traffic_permit"), "TT 1");
  assert.equal(prefillLicence(ready(check({ documentType: "taxi_traffic_permit", field: "licenceNumber", state: "missing" })), "taxi_traffic_permit"), "");
  assert.equal(prefillLicence({ kind: "off" }, "taxi_traffic_permit"), "");
  assert.equal(checkFor(ready(check({ documentId: "a" }), check({ documentId: "b", value: "X" })), "company_registration", "b")?.value, "X");
  const plate = ready(check({ documentId: "r1", documentType: "vehicle_registration", field: "plate", state: "confirmed", value: "ABC 123" }));
  assert.deepEqual(startInput(plate, "vehicle_registration", "r1", "Storgatan 1"), EMPTY_NUMBERS);
  const kbis = ready(check({ documentId: "k1", value: "1" }), check({ documentId: "k1", field: "address", state: "recorded" }), check({ documentId: "k1", field: "vat", state: "recorded" }));
  assert.deepEqual(startInput(kbis, "company_registration", "k1", "Storgatan 1"), { ...EMPTY_NUMBERS, address: "Storgatan 1" });
  assert.deepEqual(startInput(kbis, "company_registration", "k1", undefined), EMPTY_NUMBERS);
});

test("row lines: confirmed = neutral; stale tick = red; approved_before = nothing; licence / VAT / address missing on an approved paper = red; not approved = a neutral hint", () => {
  assert.deepEqual(numberChipFor(check({ state: "confirmed", documentStatus: "approved" })), { text: "Number checked", tone: "neutral" });
  assert.deepEqual(numberChipFor(check({ state: "not_confirmed", documentStatus: "approved" })), { text: "Org number changed", tone: "red" });
  assert.deepEqual(numberChipFor(check({ field: "plate", documentType: "vehicle_registration", state: "not_confirmed", documentStatus: "approved" })), { text: "Plate changed", tone: "red" });
  assert.equal(numberChipFor(check({ state: "approved_before", documentStatus: "approved" })), null);
  assert.deepEqual(numberChipFor(check({ field: "licenceNumber", documentType: "taxi_traffic_permit", state: "missing", documentStatus: "approved" })), { text: "Licence number missing", tone: "red", addLicence: true });
  assert.equal(numberChipFor(check({ field: "licenceNumber", documentType: "taxi_traffic_permit", state: "missing", documentStatus: "in_review" })), null);
  assert.equal(numberChipFor(check({ state: "missing", documentStatus: "in_review" })), null);
  assert.deepEqual(numberChipFor(check({ field: "vat", documentType: "tax_settings", state: "missing", documentStatus: "approved" })), { text: "VAT answer missing", tone: "red", hint: "Record it under Company details (seller) on the fleet page.", sellerEdit: true });
  assert.deepEqual(numberChipFor(check({ field: "address", state: "missing", documentStatus: "approved" })), { text: "Address missing", tone: "red", hint: "Record it under Company details (seller) on the fleet page.", sellerEdit: true });
  assert.deepEqual(numberChipFor(check({ field: "vat", documentType: "tax_settings", state: "missing", documentStatus: "in_review" })), { text: "VAT answer missing", tone: "neutral", hint: "Filled in when the document is approved." });
  assert.deepEqual(numberChipFor(check({ field: "address", state: "missing", documentStatus: "missing" })), { text: "Address missing", tone: "neutral", hint: "Filled in when the document is approved." });
  assert.deepEqual(numberChipFor(check({ field: "vat", documentType: "tax_settings", state: "recorded", documentStatus: "approved" })), { text: "VAT answer recorded", tone: "neutral" });
  assert.deepEqual(numberChipFor(check({ field: "address", state: "recorded", documentStatus: "in_review" })), { text: "Address recorded", tone: "neutral" });
});

test("reason of the licence number edit: 3 to 300 characters after trim", () => {
  assert.equal(reasonValid("ab"), false);
  assert.equal(reasonValid("   abc  "), true);
  assert.equal(reasonValid("x".repeat(300)), true);
  assert.equal(reasonValid("x".repeat(301)), false);
});

test("errorText: every reason of the number checks in plain words, never the number; P1b's pass-through reasons too", () => {
  assert.deepEqual([...NUMBER_ERROR_REASONS].sort(), [
    "address_required", "field_not_for_type", "fleet_address_required", "invalid_licence_number", "invalid_vat_number", "licence_number_required", "no_company",
    "org_number_changed", "org_number_confirm_required", "org_number_missing", "plate_mismatch", "plate_missing", "plate_required", "vat_number_required",
    "vat_number_without_registration", "vat_org_mismatch", "vat_required", "vehicle_not_found",
  ]);
  const texts = new Set<string>();
  for (const reason of NUMBER_ERROR_REASONS) {
    const status = reason === "vehicle_not_found" ? 404 : ["org_number_changed", "plate_mismatch", "org_number_missing", "plate_missing", "no_company"].includes(reason) ? 409 : 400;
    const text = errorText(new ApiError(status, `server text ${reason}`, { reason }));
    assert.ok(!text.startsWith("server text"), reason);
    texts.add(text);
  }
  assert.equal(texts.size, NUMBER_ERROR_REASONS.length);
  assert.equal(errorText(new ApiError(409, "x", { code: "conflict", reason: "org_number_changed" })), "The org number changed since the page was loaded. Check it again.");
  assert.equal(errorText(new ApiError(409, "x", { code: "conflict", reason: "plate_mismatch" })), "The plate typed is not the car's plate. Check the document and the car's details.");
  assert.equal(errorText(new ApiError(404, "x", { code: "not_found", reason: "vehicle_not_found" })), "The car was not found.");
  // P1b's own strings are reused where its admin has them.
  assert.equal(errorText(new ApiError(400, "x", { reason: "vat_number_required" })), "Enter the VAT number.");
  assert.equal(errorText(new ApiError(400, "x", { reason: "fleet_address_required" })), "Enter the company address.");
  // Only the org number tick is reset by a 409; a wrong plate keeps the typed text.
  assert.equal(isStaleValue(new ApiError(409, "x", { reason: "org_number_changed" })), true);
  assert.equal(isStaleValue(new ApiError(409, "x", { reason: "plate_mismatch" })), false);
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
  // The plate tick is gone (P1d-2: the plate is typed).
  assert.ok(!keys.includes("Plate typed by the company: {0}") && !keys.includes("Tick that the plate matches the document."));
});
