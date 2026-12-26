import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";
import type { BankReview, BankReviewState, DocumentSummary } from "./types.ts";

/**
 * The check of a driver's bank (contract.json#driverBankDetails; owner 2026-12-26). Two steps: the bank statement alone is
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
const STATES: readonly unknown[] = ["none", "in_review", "rejected", "approved"];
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

/** Both parts are there, the statement is clear and the bank is not approved already. The server checks the same. */
export const canDecideBank = (check: BankCheck): boolean => check.statement?.status === "clear" && check.bank !== null && check.state !== "approved";

type Decision = "approved" | "rejected";
/** The decision names the file and the bank that were on the screen: the server refuses it (bank_changed) when either is new. */
export function decideBody(seen: BankCheck, decision: Decision, note: string) {
  if (!seen.statement || !seen.bank) return null;
  return { decision, ...(note ? { note } : {}), documentId: seen.statement.documentId, documentVersion: seen.statement.version, bankId: seen.bank.bankId };
}
export const decideBank = (client: LiveClient, driverId: string, body: NonNullable<ReturnType<typeof decideBody>>) => client.post(`${pathOf(driverId)}/bank/review`, body);

/** The review of the statement alone: it is marked clear, never approved. */
export const statementReviewBody = (decision: Decision): { decision: "clear" | "rejected" } => ({ decision: decision === "approved" ? "clear" : "rejected" });

export const bankChanged = (error: unknown): boolean => error instanceof ApiError && error.reason === "bank_changed";

/** The one state of the bank row and of the Earnings box: the bank's once it is decided, before that the newest statement's. */
export function bankRowState(document: Pick<DocumentSummary, "status"> | null | undefined, renewal: Pick<DocumentSummary, "status"> | null | undefined, review: BankReview | undefined): string {
  const status = (renewal ?? document)?.status ?? "missing";
  if (review?.state === "approved") return "approved";
  // A new file sent after the bank was rejected waits for its own check.
  if (review?.state === "rejected" && status !== "in_review") return "rejected";
  // An approved statement is not an approved bank.
  return status === "approved" && review ? "clear" : status;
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
  return { state: review["state"] as BankReviewState, ...(words(review["last4"]) ? { last4: review["last4"] } : {}) };
}
