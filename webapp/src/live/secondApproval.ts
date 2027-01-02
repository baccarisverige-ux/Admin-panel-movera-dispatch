import { tr, trx } from "../i18n/index.ts";
import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";
import { tooManyDecimals } from "../pricing/numberInput.ts";
import { isRefundReason, type RefundReasonCode } from "./refundReasons.ts";
import { moneyPost } from "./moneyKey.ts";

/**
 * v0.18.226 (contract.json#adminApproval; fix plan 13b, owner Q5 + P1 4a "START ON"): admin refunds over the maximum
 * wait for a second admin (answer 202 pending_approval) or, for the only admin, his own fresh two-step code. The server
 * decides everything; the panel shows the setting, the queue, and the 202 text.
 */
export type ApprovalSetting = { on: boolean; maxMinor: Record<string, number>; defaults: { on: boolean; maxMinor: Record<string, number> }; updatedAt?: string; updatedBy?: string };
export type ApprovalItem = { approvalId: string; action: string; targetType: string; targetId: string; status: "pending_approval" | "approved" | "rejected" | "expired"; requestedBy: string; requestedAt: string; decidedBy?: string; decidedAt?: string; decisionNote?: string; amount?: { amountMinor: number; currency: string }; reasonCode?: RefundReasonCode; run?: { count: number; total: { amountMinor: number; currency: string }[] } };

const nums = (raw: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries((raw ?? {}) as Record<string, unknown>).filter(([k, v]) => /^[A-Z]{3}$/.test(k) && typeof v === "number" && Number.isInteger(v) && v > 0)) as Record<string, number>;

export function approvalSettingOf(body: unknown): ApprovalSetting | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const d = (b.defaults ?? {}) as Record<string, unknown>;
  if (typeof b.on !== "boolean") return null;
  return { on: b.on, maxMinor: nums(b.maxMinor), defaults: { on: d.on !== false, maxMinor: nums(d.maxMinor) }, ...(typeof b.updatedAt === "string" ? { updatedAt: b.updatedAt } : {}), ...(typeof b.updatedBy === "string" ? { updatedBy: b.updatedBy } : {}) };
}

export function approvalItemOf(raw: unknown): ApprovalItem | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r.approvalId !== "string" || typeof r.action !== "string" || typeof r.status !== "string") return null;
  const amount = r.amount as { amountMinor?: unknown; currency?: unknown } | undefined;
  return {
    approvalId: r.approvalId,
    action: r.action,
    targetType: String(r.targetType ?? ""),
    targetId: String(r.targetId ?? ""),
    status: r.status as ApprovalItem["status"],
    requestedBy: String(r.requestedBy ?? ""),
    requestedAt: String(r.requestedAt ?? ""),
    ...(typeof r.decidedBy === "string" ? { decidedBy: r.decidedBy } : {}),
    ...(typeof r.decidedAt === "string" ? { decidedAt: r.decidedAt } : {}),
    ...(typeof r.decisionNote === "string" ? { decisionNote: r.decisionNote } : {}),
    ...(amount && typeof amount.amountMinor === "number" && typeof amount.currency === "string" ? { amount: { amountMinor: amount.amountMinor, currency: amount.currency } } : {}),
    ...(isRefundReason(r.reasonCode) ? { reasonCode: r.reasonCode } : {}),
    ...(runOf(r.run) ? { run: runOf(r.run)! } : {}),
  };
}

/** v0.18.226 Part B (Fable ruling 7): a weekly run's count and its total per currency (never added). */
function runOf(raw: unknown): ApprovalItem["run"] | null {
  const run = raw as { count?: unknown; total?: unknown } | null | undefined;
  if (!run || typeof run.count !== "number" || !Array.isArray(run.total)) return null;
  return { count: run.count, total: run.total.filter((m): m is { amountMinor: number; currency: string } => typeof m?.amountMinor === "number" && typeof m?.currency === "string").map((m) => ({ amountMinor: m.amountMinor, currency: m.currency })) };
}

/** A 202 answer of a counted action: { status: "pending_approval", approvalId } — else null (the action ran). */
export function pendingOf(body: unknown): { approvalId: string } | null {
  const b = (body ?? {}) as Record<string, unknown>;
  return b.status === "pending_approval" && typeof b.approvalId === "string" ? { approvalId: b.approvalId } : null;
}

/** The 403 that asks the ONLY admin for his own code (adminApproval.selfApproval). */
export const needsOwnCode = (error: unknown) => error instanceof ApiError && error.reason === "second_factor_required";

/**
 * v0.18.226 Part B (Fable condition on the LiveTripMoney hunk): the only admin's code field shows only after the server
 * asked for it (403 second_factor_required), for 10 minutes or until it was used, never as a permanent second field.
 * Every site shows its error through errorText → approvalErrorText, so the ask is noted here, once; listeners run after
 * the render that read the error.
 */
const ASK_WINDOW_MS = 10 * 60_000;
let askedAt = 0;
const askListeners = new Set<() => void>();
const tellAsk = () => queueMicrotask(() => askListeners.forEach((listener) => listener()));
export const noteSecondFactorAsk = (now = Date.now()): void => { if (askedAt !== now) { askedAt = now; tellAsk(); } };
export const clearSecondFactorAsk = (): void => { if (askedAt) { askedAt = 0; tellAsk(); } };
export const secondFactorAsked = (now = Date.now()): boolean => askedAt > 0 && now - askedAt < ASK_WINDOW_MS;
export const onSecondFactorAsk = (listener: () => void): (() => void) => { askListeners.add(listener); return () => { askListeners.delete(listener); }; };

export function approvalErrorText(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  switch (error.reason) {
    case "second_factor_required": noteSecondFactorAsk(); return tr("This amount is over the limit. Enter your two-step sign-in code to approve it yourself.");
    case "own_request": return tr("A second admin must approve your own request.");
    case "totp_not_enrolled": return tr("Set up two-step sign-in to approve amounts over the limit.");
    case "invalid_totp_code": return tr("That code is not right. Wait for a new code and try again.");
    case "approval_approved": return tr("This request is already approved.");
    case "approval_rejected": return tr("This request is already rejected.");
    case "approval_expired": return tr("This request expired.");
    // v0.18.226 P1 step 5 (contract.json#finish.refund.reasons.errorTexts).
    case "trip_disputed": return tr("The bank is handling a dispute for this ride. Refund after it is decided.");
    case "reason_conflict": return tr("The reason and \"take from the driver\" do not match.");
    case "reason_required": return tr("Pick who carries the refund on the trip page.");
    // v0.18.226 P1 step 8 (a) (contract.json#cardPayments.cardNeedsTwoFactor.errorTexts).
    case "card_needs_two_factor": return tr("Card payments need two-step sign-in for every admin. Turn on \"Require two-step sign-in for every admin\" first, then publish again.");
    case "two_factor_needed_for_card": return tr("Card payments are on in at least one zone. Turn them off first, or keep two-step sign-in required.");
    default: return null;
  }
}

export async function loadApprovalSetting(client: LiveClient): Promise<ApprovalSetting | null> {
  return approvalSettingOf(await client.json("/admin/payments/second-approval"));
}
/** Super admin: on / off and the maximum per currency (MAJOR units typed, sent in minor units); reason + own code. */
export async function saveApprovalSetting(client: LiveClient, on: boolean, maxMajor: Record<string, string>, reason: string, code: string, minorDigits: (currency: string) => number): Promise<ApprovalSetting | null> {
  const why = reason.trim();
  if (why.length < 3) throw new Error(tr("Write a reason."));
  const maxMinor: Record<string, number> = {};
  for (const [currency, raw] of Object.entries(maxMajor)) {
    const text = raw.trim().replace(",", ".");
    if (!text) continue;
    if (tooManyDecimals(text, minorDigits(currency))) throw new Error(trx("Enter a number like 12.5, without spaces or thousands separators."));
    const value = Math.round(Number(text) * 10 ** minorDigits(currency));
    if (!Number.isFinite(value) || value <= 0) throw new Error(tr("A maximum must be a number above 0."));
    maxMinor[currency] = value;
  }
  const proof = /^[0-9]{6}$/.test(code.trim()) ? { totpCode: code.trim() } : { recoveryCode: code.trim() };
  return approvalSettingOf(await client.put("/admin/payments/second-approval", { on, maxMinor, reason: why.slice(0, 300), ...proof }));
}

export async function loadApprovals(client: LiveClient, status: ApprovalItem["status"]): Promise<ApprovalItem[]> {
  const body = (await client.json(`/admin/approvals?status=${status}&limit=50`)) as { items?: unknown[] };
  return (body?.items ?? []).map(approvalItemOf).filter((x): x is ApprovalItem => x !== null);
}
export async function decide(client: LiveClient, approvalId: string, decision: "approve" | "reject", note: string): Promise<unknown> {
  const text = note.trim();
  return moneyPost(client, `approval:${approvalId}`, `/admin/approvals/${encodeURIComponent(approvalId)}/${decision}`, text ? { note: text.slice(0, 500) } : {});
}

/** The server's own rejection at the moment of Approve: the payout, the run or the refund changed since it was asked. */
const CHANGED_NOTE = /^(?:payout_changed|run_changed|refund_changed):\s*/;
const CHANGED = "Not approved: it changed since it was asked. The requester must ask again." as const;
/**
 * What a decision says, from the request the server answers with (contract.json#adminApproval): the server can reject a
 * request at the moment of Approve, and then nothing was paid. Words: owner 2027-01-01, decided by the release Fable.
 */
export function decidedText(answer: unknown) {
  const { status, decisionNote } = (answer ?? {}) as { status?: unknown; decisionNote?: unknown };
  if (status === "approved") return "Approved." as const;
  if (status === "expired") return "Expired" as const;
  if (status !== "rejected") return "Something failed." as const;
  return typeof decisionNote === "string" && CHANGED_NOTE.test(decisionNote) ? CHANGED : "Rejected." as const;
}
/** Why a request was not approved, as a person reads it: a server rejection without its code, a colleague's note as written. Of a refund the server writes a technical line: never shown. */
export const decisionNoteText = (note: string): string => (/^refund_changed:/.test(note) ? tr(CHANGED) : note.replace(CHANGED_NOTE, ""));

/** Minor-unit digits per currency (SEK / EUR 2, TND 3). */
export const minorDigitsOf = (currency: string) => (currency === "TND" ? 3 : 2);
export const toMajor = (minor: number, currency: string) => String(minor / 10 ** minorDigitsOf(currency));
export const ACTION_LABEL: Record<string, string> = {
  "trip.refund": "Trip refund",
  "refund.paid": "Refund paid by hand",
  "refund.given_back": "Failed card refund marked as given back",
  "rider.fee_stripe_refund": "Fee card refund",
  // v0.18.226 Part B (contract.json#adminApproval.partB.actions).
  "money.wallet_credit": "Rider wallet credit",
  "money.payout_create": "Payout made by hand",
  "money.payout_run": "Weekly payout run",
  "money.payout_adjustment": "Payout adjustment",
  "money.driver_pay": "Driver pay change",
  "trip.adjust": "Trip change (driver pay)",
  "money.driver_bonus": "Driver bonus on a trip",
  "money.reverse_no_show": "No-show reversal",
};

/** A refund answer for screens that only show a fixed done text: the waiting text when it is held, else the done text. */
export const refundAnswerText = (answer: unknown, doneText: string) => (pendingOf(answer) ? tr("Over the limit: waiting for a second admin.") : doneText);
/** For runners that show a fixed done text (LivePayouts.run): a held answer carries its own text. */
export type HeldNotice = { heldNotice: string };
export const heldMark = (answer: unknown): unknown => (pendingOf(answer) ? ({ heldNotice: tr("Over the limit: waiting for a second admin.") } satisfies HeldNotice) : answer);
export const heldNoticeOf = (result: unknown): string | null => (result && typeof result === "object" && typeof (result as HeldNotice).heldNotice === "string" ? (result as HeldNotice).heldNotice : null);
