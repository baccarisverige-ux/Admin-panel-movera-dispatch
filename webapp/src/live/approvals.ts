import { COUNTRY_LABEL } from "../i18n/countries.ts";
import { tr, trx, uiLocale, type MessageKey } from "../i18n/index.ts";
import type { LiveClient } from "./session.ts";
import { liveMoney, shortId } from "./format.ts";
import { moneyPost } from "./moneyKey.ts";
import { readAllPages } from "./allPages.ts";
import { ACTION_LABEL, approvalItemOf, type ApprovalItem } from "./secondApproval.ts";

/**
 * The Approvals page (owner 25 Dec; contract 0.18.320 contract.json#adminApproval.page): what its lines say. Every new
 * field is optional: a field the server does not send is a line that is left out, never "0" or a dash.
 */
type Money = { amountMinor: number; currency: string };
export type ApprovalPerson = { type: "rider" | "driver"; id: string; firstName?: string };
export type ApprovalRequest = ApprovalItem & {
  requestedByName?: string;
  decidedByName?: string;
  reason?: string;
  expiresAt?: string;
  closedBy?: "admin" | "changed";
  person?: ApprovalPerson;
  /** Only on a weekly payout run. */
  country?: string;
  periodStart?: string;
  periodEnd?: string;
};
export type ApprovalDetails = {
  approval: ApprovalRequest;
  person?: ApprovalPerson;
  ride?: { tripId: string; pickupAddress?: string; dropoffAddress?: string; price?: Money; paymentMethod?: string; refunded?: Money };
  payer?: "driver" | "movera";
  payouts?: { items: { payoutId: string; driverId: string; driverFirstName?: string; rides: number; amount: Money }[]; total: Money[]; complete: boolean };
  earlier: ApprovalRequest[];
};

/** Starts with ["live", "approvals"], so the admin event "approval.changed" refreshes all of it. */
export const APPROVALS_KEY = ["live", "approvals"] as const;

type Raw = Record<string, unknown>;
const rec = (raw: unknown): Raw => (raw && typeof raw === "object" ? (raw as Raw) : {});
const text = (raw: unknown): string | undefined => (typeof raw === "string" && raw.trim() ? raw.trim() : undefined);
const money = (raw: unknown): Money | undefined => {
  const m = rec(raw);
  return typeof m.amountMinor === "number" && typeof m.currency === "string" ? { amountMinor: m.amountMinor, currency: m.currency } : undefined;
};
const list = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw : []);
const oneOf = <T extends string>(raw: unknown, values: readonly T[]): T | undefined => values.find((v) => v === raw);
/** Without the keys that have no value: an absent field stays absent. */
const only = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

function personOf(raw: unknown): ApprovalPerson | undefined {
  const p = rec(raw);
  const type = oneOf(p.type, ["rider", "driver"] as const);
  const id = text(p.id);
  return type && id ? only({ type, id, firstName: text(p.firstName) }) : undefined;
}

export function requestOf(raw: unknown): ApprovalRequest | null {
  const item = approvalItemOf(raw);
  if (!item) return null;
  const r = rec(raw);
  return only({
    ...item,
    requestedByName: text(r.requestedByName),
    decidedByName: text(r.decidedByName),
    reason: text(r.reason),
    expiresAt: text(r.expiresAt),
    closedBy: oneOf(r.closedBy, ["admin", "changed"] as const),
    person: personOf(r.person),
    country: text(r.country),
    periodStart: text(r.periodStart),
    periodEnd: text(r.periodEnd),
  });
}
const requestsOf = (raw: unknown): ApprovalRequest[] => list(raw).map(requestOf).filter((x): x is ApprovalRequest => x !== null);

export function detailsOf(raw: unknown): ApprovalDetails | null {
  const r = rec(raw);
  const approval = requestOf(r.approval);
  if (!approval) return null;
  const t = rec(r.ride);
  const tripId = text(t.tripId);
  const run = r.payouts ? rec(r.payouts) : null;
  return only({
    approval,
    person: personOf(r.person),
    ride: tripId ? only({ tripId, pickupAddress: text(t.pickupAddress), dropoffAddress: text(t.dropoffAddress), price: money(t.price), paymentMethod: text(t.paymentMethod), refunded: money(t.refunded) }) : undefined,
    payer: oneOf(r.payer, ["driver", "movera"] as const),
    payouts: run
      ? {
          items: list(run.items).map(rec).flatMap((o) => {
            const amount = money(o.amount);
            return amount && typeof o.rides === "number" ? [only({ payoutId: String(o.payoutId ?? ""), driverId: String(o.driverId ?? ""), driverFirstName: text(o.driverFirstName), rides: o.rides, amount })] : [];
          }),
          total: list(run.total).map(money).filter((m): m is Money => m !== undefined),
          complete: run.complete === true,
        }
      : undefined,
    earlier: requestsOf(rec(r.earlier).items),
  });
}

/* ---- reading and deciding */
/** The money requests, as the queue in Payments; the known kinds also when the server sends no amount. */
export const shown = (item: ApprovalRequest): boolean => item.amount !== undefined || item.action in ACTION_LABEL;

/** Every waiting request the server lists for this admin, his own included: the list and the number in the menu. */
export async function readWaiting(client: LiveClient): Promise<ApprovalRequest[]> {
  return requestsOf((await readAllPages<unknown>(client, "/admin/approvals?status=pending_approval&limit=50")).items).filter(shown);
}
export async function readHistory(client: LiveClient, cursor: string | null): Promise<{ items: ApprovalRequest[]; nextCursor: string | null }> {
  const body = await client.json<{ items?: unknown[]; nextCursor?: string | null }>(`/admin/approvals?status=approved&status=rejected&status=expired&limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
  return { items: requestsOf(body?.items).filter(shown), nextCursor: body?.nextCursor || null };
}
/** A server from before 0.18.320 has no details read (404 without the reason): the window then shows the row's own fields. */
export const detailsMissing = (error: unknown): boolean => {
  const e = rec(error);
  return e.status === 404 && e.reason !== "approval_not_found";
};
export async function readDetails(client: LiveClient, approvalId: string): Promise<ApprovalDetails | null> {
  try {
    return detailsOf(await client.json<unknown>(`/admin/approvals/${encodeURIComponent(approvalId)}`));
  } catch (error) {
    if (detailsMissing(error)) return null;
    throw error;
  }
}
/** Sends the decision; the words to show come from how the request really ended, not from the button. */
export async function sendDecision(client: LiveClient, approvalId: string, decision: "approve" | "reject", note: string): Promise<string> {
  const why = note.trim();
  const ended = requestOf(await moneyPost<unknown>(client, `approval:${approvalId}`, `/admin/approvals/${encodeURIComponent(approvalId)}/${decision}`, why ? { note: why.slice(0, 500) } : {}));
  if (ended?.status === "rejected") return changedText(ended) ?? tr("Rejected.");
  return decision === "approve" ? tr("Approved.") : tr("Rejected.");
}
export const mayDecide = (item: ApprovalRequest, me: string, canDecide: boolean): boolean => canDecide && item.status === "pending_approval" && item.requestedBy !== me;

/* ---- the lines */
/** Requests that give money to the rider or the driver; the other kinds go both ways and need the server's direction. */
const GIVES_MONEY: ReadonlySet<string> = new Set(["trip.refund", "refund.paid", "rider.fee_stripe_refund", "money.wallet_credit", "money.payout_create", "money.payout_run", "money.driver_bonus", "money.reverse_no_show"]);
/** THE rule for + and −, for the list, the window and the history alike (owner 25 Dec): + a person gets money, − it is taken. */
const signOf = (item: ApprovalRequest): string => (item.moneyDirection === "taken" ? "−" : item.moneyDirection === "added" || GIVES_MONEY.has(item.action) ? "+" : "");
/** A run in several currencies has a sum in each; they are never added up. */
const moneyText = (item: ApprovalRequest, sign = ""): string | null => {
  const sums = item.run && item.run.total.length > 1 ? item.run.total : [item.amount ?? item.run?.total[0]].filter((m): m is Money => m !== undefined);
  return sums.map((m) => `${sign}${liveMoney({ ...m, amountMinor: Math.abs(m.amountMinor) })}`).join(" · ") || null;
};
export const signedAmount = (item: ApprovalRequest): string | null => moneyText(item, signOf(item));

/** "25 déc.", with the year only when it is not this year. */
export function dayText(at: string, now = new Date()): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(uiLocale(), { day: "numeric", month: "short", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }).format(date);
}
const join = (...parts: (string | null | undefined)[]): string => parts.filter(Boolean).join(" · ");
export function whenText(at: string | undefined, now = new Date()): string {
  const day = at ? dayText(at, now) : "";
  return day && join(day, new Intl.DateTimeFormat(uiLocale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at!)));
}

const askerOf = (item: ApprovalRequest, me: string): string | undefined => (item.requestedBy === me && item.status === "pending_approval" ? tr("you") : item.requestedByName);
/** The window's "Asked by" value: name · date · time (no name = the date alone). */
export const askedValue = (item: ApprovalRequest, me: string, now = new Date()): string => join(askerOf(item, me), whenText(item.requestedAt, now));
export function askedLine(item: ApprovalRequest, me: string, now = new Date()): string {
  const name = askerOf(item, me);
  return join(name ? tr("Asked by {0}{1}", [name, ""]) : tr("Requested"), whenText(item.requestedAt, now));
}

/** Approved by an admin, but the payout had changed: the server closed it (older servers: only the note's code says so). */
const CHANGED = /^(run_changed|payout_changed)\b/;
const wasChanged = (item: ApprovalRequest): boolean => item.status === "rejected" && (item.closedBy === "changed" || (item.closedBy === undefined && CHANGED.test(item.decisionNote ?? "")));
const changedText = (item: ApprovalRequest): string | null => {
  if (!wasChanged(item)) return null;
  return item.action === "money.payout_run" ? tr("The list has changed since the request: nothing was paid.") : tr("The payout changed since it was asked. Ask again.");
};

/** How it ended, in one line: who and when. A request the server closed was refused by nobody. */
export function decidedLine(item: ApprovalRequest, now = new Date()): string | null {
  const name = item.decidedByName;
  switch (item.status) {
    case "approved": return join(name ? tr("Approved by {0}", [name]) : tr("Approved"), whenText(item.decidedAt, now));
    case "rejected": return join(name && !wasChanged(item) ? tr("Rejected by {0}", [name]) : tr("Rejected"), whenText(item.decidedAt, now));
    case "expired": return join(tr("Expired"), whenText(item.expiresAt, now));
    default: return null;
  }
}
/** The same as a line of the window: its name and its value. */
export function decidedEntry(item: ApprovalRequest, now = new Date()): { name: string; value: string } | null {
  const by = item.decidedByName;
  const at = whenText(item.decidedAt, now);
  switch (item.status) {
    case "approved": return { name: by ? tr("Approved by") : tr("Approved"), value: join(by, at) };
    case "rejected": return { name: by && !wasChanged(item) ? tr("Rejected by") : tr("Rejected"), value: join(wasChanged(item) ? null : by, at) };
    case "expired": return { name: tr("Expired"), value: whenText(item.expiresAt, now) };
    default: return null;
  }
}
export const refusalText = (item: ApprovalRequest): string | null => (item.status === "rejected" ? changedText(item) ?? item.decisionNote ?? null : null);

/** The kinds about one ride: their target is the ride, whatever the target type says (a fee refund says "rider"). */
const ABOUT_A_RIDE: ReadonlySet<string> = new Set(["trip.refund", "rider.fee_stripe_refund", "money.driver_pay", "trip.adjust", "money.driver_bonus", "money.reverse_no_show"]);
export const tripIdOf = (item: ApprovalRequest): string | null => (item.targetId && (item.targetType === "trip" || ABOUT_A_RIDE.has(item.action)) ? item.targetId : null);
export const payoutsText = (count: number): string => (count === 1 ? tr("1 driver payout") : tr("{0} driver payouts", [count]));
const countryText = (item: ApprovalRequest): string | null => (item.country ? trx((COUNTRY_LABEL as Record<string, string>)[item.country] ?? item.country) : null);
/** The run's period and country; a country may pay every two weeks, so the start is never worked out from the end. */
export const periodText = (item: ApprovalRequest, now = new Date()): string | null =>
  item.periodStart && item.periodEnd ? join(`${dayText(item.periodStart, now)} – ${dayText(item.periodEnd, now)}`, countryText(item)) : null;
/** What the row is about: the ride, the person or the number of payouts, then the asker's words. */
export function aboutLine(item: ApprovalRequest): string {
  const country = countryText(item);
  if (item.run && country) return join(payoutsText(item.run.count), country);
  const trip = tripIdOf(item);
  const about = item.run ? payoutsText(item.run.count)
    : trip ? tr("Trip {0}", [shortId(trip)])
    : item.person?.firstName ? item.person.firstName
    : item.targetType === "rider" ? `${tr("Rider")} ${shortId(item.targetId)}`
    : item.targetType === "driver" ? `${tr("Driver")} ${shortId(item.targetId)}` : null;
  return join(about, item.reason);
}

const REFUND = "The rider is refunded {0}. Paid in the car: they choose where the money goes. Paid by card: it goes back to the card.";
const PAY = "The driver's pay for this trip changes. The rider's price does not change.";
const SENTENCE: Record<string, MessageKey> = {
  "trip.refund": REFUND,
  "refund.paid": "The refund is noted as paid. The money was already sent by hand.",
  "rider.fee_stripe_refund": "The fee is refunded to the rider's card.",
  "money.wallet_credit": "{0} is added to the rider's wallet. The rider is told.",
  "money.payout_create": "A payout with this amount is made for the driver.",
  "money.payout_run": "The {0} payouts can be paid to the drivers. If the list has changed since the request, nothing is paid and the request is refused.",
  "money.payout_adjustment": "{0} is added to the driver's next payout, or taken from it.",
  "money.driver_pay": PAY,
  "trip.adjust": PAY,
  "money.driver_bonus": "{0} is added to the driver's pay for this trip.",
  "money.reverse_no_show": "The fee is given back to the rider and the trip becomes {0}.",
};
function sentenceKey(item: ApprovalRequest, paymentMethod?: string): MessageKey | undefined {
  if (item.action === "trip.refund" && paymentMethod === "card") return "The rider is refunded {0} on their card.";
  if (item.action === "trip.refund" && paymentMethod === "cash") return "The rider is refunded {0} and chooses where the money goes.";
  if (item.action === "money.payout_adjustment" && item.moneyDirection === "added") return "{0} is added to the driver's next payout.";
  if (item.action === "money.payout_adjustment" && item.moneyDirection === "taken") return "{0} is taken from the driver's next payout.";
  if (item.action === "money.payout_run" && item.run?.count === 1) return "The payout can be paid to the driver. If the list has changed since the request, nothing is paid and the request is refused.";
  return SENTENCE[item.action];
}
/** One sentence per kind; the exact one when the method or the direction is known. null = a value is missing. */
export function approveSentence(item: ApprovalRequest, paymentMethod?: string): string | null {
  const key = sentenceKey(item, paymentMethod);
  if (!key) return null;
  if (!key.includes("{0}")) return tr(key);
  // "0 kr", in the request's own currency.
  const value = item.action === "money.payout_run" ? item.run?.count
    : item.action === "money.reverse_no_show" ? item.amount && liveMoney({ ...item.amount, amountMinor: 0 }).replace(/[.,]0+/, "")
    : moneyText(item);
  return value === undefined || value === null ? null : tr(key, [value]);
}

export function payerText(payer: "driver" | "movera" | undefined, reasonCode: string | undefined): string | null {
  if (payer === undefined) return null;
  if (payer === "driver") return tr("The driver pays");
  return reasonCode === "goodwill" ? tr("Goodwill: Movera pays") : reasonCode === "movera_fault" ? tr("Movera's fault: Movera pays") : tr("Movera pays");
}

const STATUS: Record<ApprovalRequest["status"], () => string> = { pending_approval: () => tr("Waiting for a second admin"), approved: () => tr("Approved"), rejected: () => tr("Rejected"), expired: () => tr("Expired") };
export const earlierLines = (details: ApprovalDetails, now = new Date()): string[] =>
  details.earlier.map((item) => join(signedAmount(item), dayText(item.requestedAt, now), STATUS[item.status]?.()));

/**
 * What was already given back on the ride. The server sends the sum only, and a small refund needs no approval: the date
 * stands beside it only when one approved refund of this ride is exactly that sum.
 */
export function refundedText(details: ApprovalDetails, now = new Date()): string | null {
  const refunded = details.ride?.refunded;
  if (!refunded) return null;
  if (refunded.amountMinor === 0) return tr("None");
  const made = [details.approval, ...details.earlier].filter((item) => item.action === "trip.refund" && item.status === "approved" && item.targetId === details.ride!.tripId);
  const one = made.length === 1 && made[0]!.amount?.amountMinor === refunded.amountMinor && made[0]!.amount.currency === refunded.currency ? made[0]!.decidedAt : undefined;
  return join(liveMoney(refunded), one && dayText(one, now));
}
