import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { BANK_CHECK_RIGHT, bankChanged, bankRowState, canDecideBank, checkOf, decideBody, isBankPaper, statementReviewBody, withBankPaper } from "./bankCheck.ts";
import { errorText } from "./format.ts";

const doc = (status: string, more: object = {}) => ({ documentId: "B1", type: "bank_statement", status, ...more }) as never;
const BANK = { bankId: "BK1", holderName: "Karim Exemple", iban: { iban: "FR7630006000011234567890189" } };

test("the right that checks a bank has one name", () => assert.equal(BANK_CHECK_RIGHT, "documents.approve"));

test("only the bank statement is a bank paper", () => {
  assert.equal(isBankPaper("bank_statement"), true);
  assert.equal(isBankPaper("driving_license"), false);
});

test("the row: the statement's own state until the bank is decided, then the bank's", () => {
  assert.equal(bankRowState(null, null, undefined), "missing");
  assert.equal(bankRowState(doc("in_review"), null, undefined), "in_review");
  assert.equal(bankRowState(doc("clear"), null, { state: "in_review" }), "clear");
  assert.equal(bankRowState(doc("rejected"), null, { state: "none" }), "rejected");
  assert.equal(bankRowState(doc("clear"), null, { state: "rejected" }), "rejected");
  assert.equal(bankRowState(doc("approved"), null, { state: "approved" }), "approved");
  // A new file on an older one: the new file is the one that is checked.
  assert.equal(bankRowState(doc("approved"), doc("in_review", { documentId: "B2", renewalOf: "B1" }), { state: "in_review" }), "in_review");
  assert.equal(bankRowState(doc("approved"), doc("clear", { documentId: "B2", renewalOf: "B1" }), { state: "in_review" }), "clear");
  // A statement approved before, by itself: the bank is not approved by it.
  assert.equal(bankRowState(doc("approved"), null, { state: "none" }), "clear");
});

test("the bank is decided only with a clear statement and typed details, and not again once approved", () => {
  const statement = { documentId: "B1", status: "clear" as const, version: 3 };
  assert.equal(canDecideBank({ statement, bank: BANK, state: "in_review" }), true);
  assert.equal(canDecideBank({ statement, bank: null, state: "none" }), false);
  assert.equal(canDecideBank({ statement: null, bank: BANK, state: "in_review" }), false);
  assert.equal(canDecideBank({ statement: { ...statement, status: "in_review" }, bank: BANK, state: "in_review" }), false);
  assert.equal(canDecideBank({ statement: { ...statement, status: "rejected" }, bank: BANK, state: "in_review" }), false);
  assert.equal(canDecideBank({ statement: { ...statement, status: "approved" }, bank: BANK, state: "approved" }), false);
});

test("a decision names the file and the bank that were on the screen", () => {
  const seen = { statement: { documentId: "B1", status: "clear" as const, version: 3 }, bank: BANK, state: "in_review" as const };
  assert.deepEqual(decideBody(seen, "approved", ""), { decision: "approved", documentId: "B1", documentVersion: 3, bankId: "BK1" });
  assert.deepEqual(decideBody(seen, "rejected", "Another name"), { decision: "rejected", note: "Another name", documentId: "B1", documentVersion: 3, bankId: "BK1" });
  assert.equal(decideBody({ ...seen, bank: null }, "approved", ""), null);
});

test("a statement is marked clear, never approved", () => {
  assert.deepEqual(statementReviewBody("approved"), { decision: "clear" });
  assert.deepEqual(statementReviewBody("rejected"), { decision: "rejected" });
});

test("the answer is read with care: what is not complete is missing", () => {
  const good = { statement: { documentId: "B1", status: "clear", version: 3 }, bank: BANK, state: "in_review" };
  assert.deepEqual(checkOf(good), good);
  assert.deepEqual(checkOf({ statement: null, bank: null, state: "none" }), { statement: null, bank: null, state: "none" });
  assert.deepEqual(checkOf({ statement: { documentId: "B1", status: "odd", version: 1 }, bank: { bankId: "BK1" }, state: "odd" }), { statement: null, bank: null, state: "none" });
  assert.deepEqual(checkOf({ bank: { bankId: "B", holderName: "A", se: { clearingNumber: "5491", accountNumber: "1" } }, state: "in_review" }).bank, { bankId: "B", holderName: "A", se: { clearingNumber: "5491", accountNumber: "1" } });
});

test("details typed without a statement: the paper gets its row", () => {
  assert.deepEqual(withBankPaper(["driving_license"], [], { state: "in_review" }), ["driving_license", "bank_statement"]);
  assert.deepEqual(withBankPaper(["driving_license"], [], { state: "none" }), ["driving_license"]);
  assert.deepEqual(withBankPaper(["driving_license"], [], undefined), ["driving_license"]);
  assert.deepEqual(withBankPaper(["bank_statement"], [], { state: "in_review" }), ["bank_statement"]);
  assert.deepEqual(withBankPaper([], [doc("in_review")], { state: "in_review" }), []);
});

test("every refusal has its sentence", () => {
  const of = (reason: string) => new ApiError(409, "x", { code: "conflict", reason, retryable: false });
  assert.equal(errorText(of("bank_statement_not_clear")), "The bank statement is not marked clear yet.");
  assert.equal(errorText(of("bank_details_missing")), "Missing bank details");
  assert.equal(errorText(of("bank_changed")), "The driver changed the bank or the statement. Check again.");
  assert.equal(errorText(of("bank_not_approved")), "The driver's bank is not approved. This payout cannot be paid yet.");
  assert.equal(bankChanged(of("bank_changed")), true);
  assert.equal(bankChanged(of("bank_details_missing")), false);
});
