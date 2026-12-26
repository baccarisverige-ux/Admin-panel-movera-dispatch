import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";
import type { BankReview, BankReviewState, BankStatementState, DocumentSummary, LiveMoney } from "./types.ts";
import { isNewFile } from "./newFile.ts";

/**
 * The check of a driver's bank (contract.json#driverBankDetails.review, 0.18.332; owner 2026-12-26). Two steps: the bank statement alone is
 * marked clear or rejected ("Open"); the bank is approved or rejected only in "Bank details", where the statement stands
 * beside what the driver typed. Every name of the server's calls and fields for it is in this file.
 */

/** Who checks a bank. One name in one place: OPEN with the owner; this is the right that reviews the papers today. */
export const BANK_CHECK_RIGHT = "documents.approve";

/**
 * How long the full number stays in the open window (ms); null = until the window closes. OPEN with the owner. No code is
 * asked before it (also OPEN): a code would be sent with readBankCheck below, the only call that brings the full number.
 */
export const FULL_NUMBER_STAYS_MS: number | null = null;

const BANK_PAPER = "bank_statement";
export const isBankPaper = (type: string): boolean => type === BANK_PAPER;

type StatementStatus = "in_review" | "clear" | "rejected" | "approved";
export type BankStatement = { documentId: string; status: StatementStatus; version: number };
export type TypedBank = { bankId: string; holderName: string; iban?: { iban: string; bic?: string }; se?: { clearingNumber: string; accountNumber: string } };
export type BankCheck = { statement: BankStatement | null; bank: TypedBank | null; state: BankReviewState };

type Raw = Record<string, unknown>;
const STATUSES: readonly unknown[] = ["in_review", "clear", "rejected", "approved"];
const STATES: readonly unknown[] = ["none", "statement_missing", "in_review", "refused", "approved"];
const raw = (value: unknown): Raw => (value && typeof value === "object" ? (value as Raw) : {});
const words = (value: unknown): value is string => typeof value === "string" && value !== "";

function typedOf(value: unknown): TypedBank | null {
  const bank = raw(value);
  const iban = raw(bank["iban"]);
  const se = raw(bank["se"]);
  if (!words(bank["bankId"]) || !words(bank["holderName"])) return null;
  const who = { bankId: bank["bankId"], holderName: bank["holderName"] };
  if (words(iban["iban"])) return { ...who, iban: { iban: iban["iban"], ...(words(iban["bic"]) ? { bic: iban["bic"] } : {}) } };
  if (words(se["clearingNumber"]) && words(se["accountNumber"])) return { ...who, se: { clearingNumber: se["clearingNumber"], accountNumber: se["accountNumber"] } };
  return null;
}

/** The server's answer; a part that is not complete counts as missing, so nothing half read can be approved. */
export function checkOf(value: unknown): BankCheck {
  const answer = raw(value);
  const paper = raw(answer["statement"]);
  const statement = words(paper["documentId"]) && STATUSES.includes(paper["status"]) && typeof paper["version"] === "number"
    ? { documentId: paper["documentId"], status: paper["status"] as StatementStatus, version: paper["version"] } : null;
  return { statement, bank: typedOf(answer["bank"]), state: STATES.includes(answer["state"]) ? (answer["state"] as BankReviewState) : "none" };
}

const pathOf = (driverId: string) => `/admin/drivers/${encodeURIComponent(driverId)}`;
/** The one read with the full number. The server writes an audit line for each: it is asked only when the window opens. */
export const readBankCheck = async (client: LiveClient, driverId: string): Promise<BankCheck> => checkOf(await client.json(`${pathOf(driverId)}/bank-details/review`));

/** Both parts are there, the statement is clear and nobody has decided this bank yet. The server checks the same. */
export const canDecideBank = (check: BankCheck): boolean => check.statement?.status === "clear" && check.bank !== null && check.state === "in_review";

type Decision = "approved" | "rejected";
/** The decision names the file and the bank that were on the screen: the server refuses it (bank_changed) when either is new. */
export function decideBody(seen: BankCheck, decision: Decision, note: string) {
  if (!seen.statement || !seen.bank) return null;
  return { decision, ...(note ? { note } : {}), documentId: seen.statement.documentId, documentVersion: seen.statement.version, bankId: seen.bank.bankId };
}
export const decideBank = (client: LiveClient, driverId: string, body: NonNullable<ReturnType<typeof decideBody>>) => client.post(`${pathOf(driverId)}/bank/review`, body);

/** The review of the statement alone: it is marked clear, never approved. */
export const statementReviewBody = (decision: Decision): { decision: "clear" | "rejected" } => ({ decision: decision === "approved" ? "clear" : "rejected" });

/** Refused because something is other than on the screen (also: another admin decided first): the window reads again. */
const STALE: readonly unknown[] = ["bank_changed", "bank_already_decided", "bank_statement_not_clear", "bank_details_missing"];
/** Also a new statement file sent after it was opened (409 version_mismatch with the document as it is now, newFile.ts). */
export const bankChanged = (error: unknown): boolean => (error instanceof ApiError && STALE.includes(error.reason)) || isNewFile(error);

/**
 * The one state of the bank row, the Earnings box and the payout card, as a word of domain/labels.ts. The server's own
 * word about the bank decides: a clear statement is stored as an approved document, and that is not an approved bank.
 * Without that word (an older server) the paper's own state shows, as before.
 */
export function bankRowState(document: Pick<DocumentSummary, "status"> | null | undefined, renewal: Pick<DocumentSummary, "status"> | null | undefined, review: BankReview | undefined): string {
  if (!review) return (renewal ?? document)?.status ?? "missing";
  if (review.state === "approved") return "approved";
  if (review.state === "refused") return "rejected";
  if (review.statement === "none") return "missing";
  return review.statement === "approved" ? "clear" : review.statement;
}

/**
 * Money above 0 leaves only while the bank of the one who is paid is approved (contract.json#driverBankDetails.approvedBank;
 * the server refuses it too). A payout without the bank's state (an older server) is left to the server.
 */
export function bankStopsPaying(payout: { amount: LiveMoney; bankReview?: unknown }): boolean {
  const review = bankReviewOf(payout.bankReview);
  return review !== undefined && review.state !== "approved" && payout.amount.amountMinor > 0;
}

/** Details typed without a statement: the paper gets its row all the same, so there is a place for "Bank details". */
export function withBankPaper(required: readonly string[], documents: readonly Pick<DocumentSummary, "type">[], review: BankReview | undefined): readonly string[] {
  const listed = required.includes(BANK_PAPER) || documents.some((one) => one.type === BANK_PAPER);
  return listed || !review || review.state === "none" ? required : [...required, BANK_PAPER];
}

/** The bank's part of a driver or a payout; anything unknown = not sent. */
export function bankReviewOf(value: unknown): BankReview | undefined {
  const review = raw(value);
  if (!STATES.includes(review["state"])) return undefined;
  const statement = STATUSES.includes(review["statement"]) ? (review["statement"] as BankStatementState) : "none";
  return { state: review["state"] as BankReviewState, statement, ...(words(review["last4"]) ? { last4: review["last4"] } : {}) };
}

/* The tab Banks inside Drivers (owner 2026-12-26, picture bank-list-2). */
export const BANK_FILTERS = ["waiting", "approved", "not_approved", "rejected", "all"] as const;
export type BankFilter = (typeof BANK_FILTERS)[number];
export type BankRow = { driverId: string; name: string; country: string; state: BankReviewState; statement: BankStatementState; waitingSince?: string; last4?: string };
export type BankCounts = { waiting: number; approved: number; notApproved: number; rejected: number; all: number };
export type BankPage = { items: BankRow[]; counts: BankCounts; nextCursor: string | null };
export const BANK_LIST_KEY = ["live", "bank-reviews"] as const;
export const countOf = (counts: BankCounts, filter: BankFilter): number => counts[filter === "not_approved" ? "notApproved" : filter];
export function readBanks(client: LiveClient, filter: BankFilter, zones: readonly (readonly [string, string])[], cursor: string | null): Promise<BankPage> {
  const query = new URLSearchParams([["filter", filter], ...zones.map(([key, value]) => [key, value]), ...(cursor ? [["cursor", cursor]] : [])]);
  return client.json<BankPage>(`/admin/bank-reviews?${query.toString()}`);
}
