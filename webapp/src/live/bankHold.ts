import { tr } from "../i18n/index.ts";
import { ApiError } from "../api/httpClient.ts";
import { readNumber } from "../pricing/numberInput.ts";
import { errorText } from "./format.ts";
import type { LiveClient } from "./session.ts";
import { switchCodeOf, twoFactorErrorText } from "./twoFactor.ts";

/**
 * v0.18.226 (Fable fix plan step 12, owner Q4 2026-12-16; contract.json#payoutHold.bankChange): when a driver's Stripe
 * bank account changes, the SERVER pauses all his payouts for some hours (default 72). The admin reads it on the driver
 * page (Driver.bankHold, apart from the manual payoutHold), can Release early (finance.edit, reason), changes the hours
 * (settings.publish, reason) and must confirm a Mark as paid by hand during the pause (409 bank_hold_active).
 * v0.18.301 (whoMayShorten, freshCode): Release early and SHORTER hours are for a Super admin, with a fresh code (the
 * app's 6 digits or a recovery code). Longer hours need no code.
 */
export type BankHoldNotice = { channel: "sms" | "email" | "app"; status: "sent" | "failed" | "pending" | "none" };
export type BankHold = { since: string; until: string; newLast4: string; oldLast4?: string; bankName?: string; notices: BankHoldNotice[] };
export type BankHoldSetting = { hours: number; updatedAt: string; updatedBy?: string };
export const BANK_HOLD_HOURS_MAX = 168;

const last4 = (v: unknown) => (typeof v === "string" && /^[0-9]{4}$/.test(v) ? v : null);
const CHANNELS = ["sms", "email", "app"] as const;
const STATES = ["sent", "failed", "pending", "none"] as const;

/** Driver.bankHold of the admin driver read, as is; anything the page cannot read is null. */
export function bankHoldOf(driver: unknown): BankHold | null {
  const h = (driver as { bankHold?: Record<string, unknown> } | null)?.bankHold;
  if (!h || typeof h !== "object") return null;
  const newLast4 = last4(h["newLast4"]);
  if (typeof h["since"] !== "string" || typeof h["until"] !== "string" || !newLast4 || !Array.isArray(h["notices"])) return null;
  const notices = (h["notices"] as unknown[]).flatMap((x) => {
    const n = x as Record<string, unknown>;
    return (CHANNELS as readonly unknown[]).includes(n["channel"]) && (STATES as readonly unknown[]).includes(n["status"]) ? [{ channel: n["channel"], status: n["status"] } as BankHoldNotice] : [];
  });
  const old = last4(h["oldLast4"]);
  return { since: h["since"], until: h["until"], newLast4, ...(old ? { oldLast4: old } : {}), ...(typeof h["bankName"] === "string" ? { bankName: h["bankName"] } : {}), notices };
}

/**
 * Fable step 2b (contract.json#payoutHold.bankChange.stripePayouts): Driver.stripePayouts, only while Stripe's own
 * payouts of the driver's Connect account are held (or not set back yet); null = Stripe pays out as usual.
 */
export type StripePayoutsState = "pausing" | "manual" | "restoring";
export function stripePayoutsOf(driver: unknown): StripePayoutsState | null {
  const state = (driver as { stripePayouts?: { state?: unknown } } | null)?.stripePayouts?.state;
  return state === "pausing" || state === "manual" || state === "restoring" ? state : null;
}
export const STRIPE_PAYOUTS_TEXT: Record<StripePayoutsState, string> = {
  pausing: "Stripe payouts: being set to manual (paused)…",
  manual: "Stripe payouts: manual (paused) while the pause runs.",
  restoring: "Stripe payouts: still manual; the usual schedule is being set back.",
};

export function bankHoldSettingOf(body: unknown): BankHoldSetting | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const hours = b["hours"];
  if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 0 || hours > BANK_HOLD_HOURS_MAX || typeof b["updatedAt"] !== "string") return null;
  return { hours, updatedAt: b["updatedAt"], ...(typeof b["updatedBy"] === "string" ? { updatedBy: b["updatedBy"] } : {}) };
}

/** What the hours box means: digits only ("100.000" can mean two numbers and is asked again); NaN for any other text. */
export const hoursOf = (raw: string): number => readNumber(raw, 0);

export function hoursProblem(raw: string): string | null {
  const n = hoursOf(raw);
  return Number.isInteger(n) && n >= 0 && n <= BANK_HOLD_HOURS_MAX ? null : tr("A whole number from {0} to {1}.", ["0", String(BANK_HOLD_HOURS_MAX)]);
}

export async function loadBankHold(client: LiveClient, driverId: string): Promise<{ hold: BankHold | null; stripePayouts: StripePayoutsState | null }> {
  const driver = await client.json(`/admin/drivers/${encodeURIComponent(driverId)}`);
  return { hold: bankHoldOf(driver), stripePayouts: stripePayoutsOf(driver) };
}

/** The code of the change, as the server wants it; no readable code = nothing is sent. */
function freshCode(raw: string): { totpCode: string } | { recoveryCode: string } {
  const proof = switchCodeOf(raw, false);
  if (!proof) throw new Error(tr("Enter the 6-digit code from your authenticator app."));
  return proof;
}

export async function releaseBankHold(client: LiveClient, driverId: string, reason: string, code: string): Promise<void> {
  const why = reason.trim();
  if (why.length < 3) throw new Error(tr("Write a reason."));
  const proof = freshCode(code);
  await client.post(`/admin/drivers/${encodeURIComponent(driverId)}/bank-hold/release`, { reason: why.slice(0, 300), ...proof });
}

export async function loadBankHoldSetting(client: LiveClient): Promise<BankHoldSetting | null> {
  return bankHoldSettingOf(await client.json("/admin/payments/bank-change-hold"));
}

/** `now` = the hours the page shows; the server compares with its own and refuses a shorter pause without a code. */
export async function saveBankHoldSetting(client: LiveClient, { hours, now, reason, code }: { hours: number; now: number; reason: string; code: string }): Promise<BankHoldSetting | null> {
  const why = reason.trim();
  if (why.length < 3) throw new Error(tr("Write a reason."));
  const proof = hours < now ? freshCode(code) : {};
  return bankHoldSettingOf(await client.put("/admin/payments/bank-change-hold", { hours, reason: why.slice(0, 300), ...proof }));
}

/**
 * 409 bank_hold_active of Mark as paid: the warning to confirm (both last 4 and the pause end), or null for any other
 * answer. details: ["until:<ISO>", "newLast4:<4>", "oldLast4:<4>"?].
 */
export function bankHoldWarning(error: unknown, formatTime: (iso: string) => string): string | null {
  if (!(error instanceof ApiError) || error.reason !== "bank_hold_active") return null;
  const d = Object.fromEntries(error.details.map((x) => [x.slice(0, x.indexOf(":")), x.slice(x.indexOf(":") + 1)]));
  const until = d["until"] ? formatTime(d["until"]) : "—";
  return d["oldLast4"]
    ? tr("This driver changed bank account (from •••• {0} to •••• {1}). Payouts are paused until {2}. Mark this payout paid anyway?", [d["oldLast4"], d["newLast4"] ?? "—", until])
    : tr("This driver added a bank account (•••• {0}). Payouts are paused until {1}. Mark this payout paid anyway?", [d["newLast4"] ?? "—", until]);
}

export function bankHoldErrorText(error: unknown): string {
  if (error instanceof ApiError && error.reason === "bank_hold_not_found") return tr("No bank change pause is running for this driver any more. The page was reloaded.");
  if (error instanceof ApiError && error.reason === "super_admin_only") return tr("Only the Super admin can change this.");
  const twoFactor = twoFactorErrorText(error);
  if (twoFactor) return twoFactor;
  if (error instanceof ApiError && error.status === 400) return tr("A whole number from {0} to {1}.", ["0", String(BANK_HOLD_HOURS_MAX)]);
  if (error instanceof ApiError && error.status === 403) return tr("Your role cannot do that.");
  return errorText(error);
}

/** Notice states, English keys (tr() where shown). */
export const NOTICE_LABEL: Record<BankHoldNotice["channel"], string> = { app: "App", sms: "SMS", email: "E-mail" };
export const NOTICE_STATE_LABEL: Record<BankHoldNotice["status"], string> = { sent: "sent", failed: "failed", pending: "waiting", none: "no e-mail on file" };
