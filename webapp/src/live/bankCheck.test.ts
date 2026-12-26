import { frC111BankCheck } from "../i18n/fr/c111-bank-check.ts";
import { svC111BankCheck } from "../i18n/sv/c111-bank-check.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { BANK_CHECK_RIGHT, bankChanged, bankRowState, bankStopsPaying, canDecideBank, checkOf, decideBody, isBankPaper, statementReviewBody, withBankPaper } from "./bankCheck.ts";
import { errorText } from "./format.ts";

const doc = (status: string, more: object = {}) => ({ documentId: "B1", type: "bank_statement", status, ...more }) as never;
const BANK = { bankId: "BK1", holderName: "Karim Exemple", iban: { iban: "FR7630006000011234567890189" } };

test("the right that checks a bank has one name", () => assert.equal(BANK_CHECK_RIGHT, "documents.approve"));

test("only the bank statement is a bank paper", () => {
  assert.equal(isBankPaper("bank_statement"), true);
  assert.equal(isBankPaper("driving_license"), false);
});

test("one state: the server's own word about the bank, never the paper's", () => {
  const of = (state: string, statement: string) => bankRowState(doc("approved"), null, { state, statement } as never);
  assert.equal(of("none", "none"), "missing");
  assert.equal(of("statement_missing", "none"), "missing");
  assert.equal(of("in_review", "in_review"), "in_review");
  // A clear statement is stored as an approved document: the bank is not approved by it.
  assert.equal(of("in_review", "clear"), "clear");
  assert.equal(of("none", "clear"), "clear");
  assert.equal(of("none", "in_review"), "in_review");
  assert.equal(of("refused", "clear"), "rejected");
  assert.equal(of("refused", "rejected"), "rejected");
  assert.equal(of("approved", "approved"), "approved");
  // An older server sends no word about the bank: the paper's own state, as before.
  assert.equal(bankRowState(null, null, undefined), "missing");
  assert.equal(bankRowState(doc("in_review"), null, undefined), "in_review");
  assert.equal(bankRowState(doc("approved"), doc("in_review", { documentId: "B2", renewalOf: "B1" }), undefined), "in_review");
});

test("the bank is decided once, only with a clear statement and typed details", () => {
  const statement = { documentId: "B1", status: "clear" as const, version: 3 };
  assert.equal(canDecideBank({ statement, bank: BANK, state: "in_review" }), true);
  assert.equal(canDecideBank({ statement, bank: null, state: "none" }), false);
  assert.equal(canDecideBank({ statement: null, bank: BANK, state: "statement_missing" }), false);
  assert.equal(canDecideBank({ statement: { ...statement, status: "in_review" }, bank: BANK, state: "in_review" }), false);
  assert.equal(canDecideBank({ statement: { ...statement, status: "rejected" }, bank: BANK, state: "refused" }), false);
  assert.equal(canDecideBank({ statement, bank: BANK, state: "refused" }), false);
  assert.equal(canDecideBank({ statement: { ...statement, status: "approved" }, bank: BANK, state: "approved" }), false);
});

test("money above 0 is never offered to a bank that is not approved", () => {
  const amount = { amountMinor: 100, currency: "SEK" } as never;
  assert.equal(bankStopsPaying({ amount, bankReview: { state: "approved", statement: "approved" } }), false);
  for (const state of ["none", "statement_missing", "in_review", "refused"]) assert.equal(bankStopsPaying({ amount, bankReview: { state, statement: "clear" } }), true, state);
  assert.equal(bankStopsPaying({ amount: { amountMinor: 0, currency: "SEK" } as never, bankReview: { state: "none", statement: "none" } }), false);
  assert.equal(bankStopsPaying({ amount }), false, "an older server: it answers itself");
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
  assert.deepEqual(withBankPaper(["driving_license"], [], { state: "statement_missing", statement: "none" }), ["driving_license", "bank_statement"]);
  assert.deepEqual(withBankPaper(["driving_license"], [], { state: "none", statement: "none" }), ["driving_license"]);
  assert.deepEqual(withBankPaper(["driving_license"], [], undefined), ["driving_license"]);
  assert.deepEqual(withBankPaper(["bank_statement"], [], { state: "statement_missing", statement: "none" }), ["bank_statement"]);
  assert.deepEqual(withBankPaper([], [doc("in_review")], { state: "statement_missing", statement: "none" }), []);
});

test("every refusal has its sentence", () => {
  const of = (reason: string) => new ApiError(409, "x", { code: "conflict", reason, retryable: false });
  assert.equal(errorText(of("bank_statement_not_clear")), "The bank statement is not marked clear yet.");
  assert.equal(errorText(of("bank_details_missing")), "Missing bank details");
  assert.equal(errorText(of("bank_changed")), "The driver changed the bank or the statement. Check again.");
  assert.equal(errorText(of("bank_not_approved")), "The bank is not approved. This payout cannot be paid yet.");
  assert.equal(errorText(of("bank_already_decided")), "This bank is already approved or rejected.");
  assert.equal(errorText(of("bank_storage_unavailable")), "The bank details cannot be read on the server now.");
  assert.equal(bankChanged(of("bank_already_decided")), true);
  assert.equal(bankChanged(of("bank_changed")), true);
  assert.equal(bankChanged(of("bank_details_missing")), true, "the window reads again, so the missing part shows");
  assert.equal(bankChanged(of("bank_not_approved")), false);
});

test("Swedish and French: clear means in order, not readable (owner 2026-12-26)", () => {
  assert.equal(svC111BankCheck["Mark clear"], "Markera som i sin ordning");
  assert.equal(frC111BankCheck["Mark clear"], "Marquer comme en règle");
  assert.equal(svC111BankCheck["Clear, not approved"], "I sin ordning, inte godkänt");
  assert.equal(frC111BankCheck["Clear, not approved"], "En règle, non approuvé");
  assert.doesNotMatch(Object.values(svC111BankCheck).join(" "), /läsbar/i);
  assert.doesNotMatch(Object.values(frC111BankCheck).join(" "), /lisible/i);
});
