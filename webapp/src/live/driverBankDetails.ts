import type { BankReviewState } from "./types.ts";
import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";
import type { BankDetailsWord } from "./bankDetailsWords.ts";
import { switchCodeOf } from "./twoFactor.ts";

/**
 * Contract v0.18.281 (contract.json#driverBankDetails.adminRead / .reveal): the bank a driver typed in the app. The page
 * reads it masked; the full number comes only from the one reveal call (Super admin, a reason, a fresh code) and is kept in
 * the page for 60 seconds, never in the query cache or the browser's storage.
 */
const CHANNELS = ["app", "sms", "email", "sms_old", "email_old"] as const;
const STATES = ["sent", "failed", "pending", "none"] as const;
export type BankNoticeChannel = (typeof CHANNELS)[number];
export type BankNotice = { channel: BankNoticeChannel; status: (typeof STATES)[number] };
type Kind = "se" | "iban";
export type BankHistoryRow = { changedAt: string; kind: Kind; last4: string; bankName?: string };
export type DriverBankDetails = { history: BankHistoryRow[]; notices: BankNotice[] } & (
  | { status: "none" }
  | { status: "saved"; kind: Kind; country?: string; last4: string; bankName?: string; changedAt: string; holdUntil?: string; nameDiffers?: boolean }
);
export type FullBank = {
  kind: Kind;
  holderName: string;
  se?: { clearingNumber: string; accountNumber: string };
  iban?: { iban: string; bic?: string };
  revealedAt: string;
  changedAt?: string;
  holdUntil?: string;
  manualHold?: boolean;
  nameDiffers: boolean;
  /** v0.18.332 (contract.json#driverBankDetails.review): whether this bank is approved; absent from an older server. */
  state?: BankReviewState;
};

type Raw = Record<string, unknown>;
const text = (raw: Raw, name: string) => (typeof raw[name] === "string" ? { [name]: raw[name] } : {});
const rowOf = (raw: Raw): BankHistoryRow | null =>
  typeof raw["changedAt"] === "string" && (raw["kind"] === "se" || raw["kind"] === "iban") && typeof raw["last4"] === "string" && /^[0-9A-Z]{4}$/.test(raw["last4"])
    ? { changedAt: raw["changedAt"], kind: raw["kind"], last4: raw["last4"], ...text(raw, "bankName") }
    : null;
const listOf = (value: unknown) => (Array.isArray(value) ? (value as Raw[]) : []);

/** Only the masked fields of the answer are taken; null = nothing to show. */
function bankOf(body: unknown): DriverBankDetails | null {
  const raw = (body ?? {}) as Raw;
  const history = listOf(raw["history"]).flatMap((one) => rowOf(one) ?? []);
  const notices = listOf(raw["notices"]).filter((n) => (CHANNELS as readonly unknown[]).includes(n["channel"]) && (STATES as readonly unknown[]).includes(n["status"])).map((n) => ({ channel: n["channel"], status: n["status"] }) as BankNotice);
  const row = raw["status"] === "saved" ? rowOf(raw) : null;
  if (row) return { status: "saved", ...row, ...text(raw, "country"), ...text(raw, "holdUntil"), ...(typeof raw["nameDiffers"] === "boolean" ? { nameDiffers: raw["nameDiffers"] } : {}), history, notices };
  return notices.length > 0 ? { status: "none", history, notices } : null;
}

const pathOf = (driverId: string) => `/admin/drivers/${encodeURIComponent(driverId)}/bank-details`;

export async function loadDriverBankDetails(client: LiveClient, driverId: string): Promise<DriverBankDetails | null> {
  try {
    return bankOf(await client.json(pathOf(driverId)));
  } catch (error) {
    // A server from before 0.18.321.
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export type RevealBody = { reason: string } & ({ totpCode: string } | { recoveryCode: string });
/** What a Super admin typed, checked before anything is sent. */
export function revealRequest({ role, reason, code }: { role: string | null; reason: string; code: string }): { ok: RevealBody } | { refused: "role" | "reason" | "code" } {
  if (role !== "super") return { refused: "role" };
  const why = reason.trim();
  if (why.length < 3 || why.length > 300) return { refused: "reason" };
  const proof = switchCodeOf(code, false);
  return proof ? { ok: { reason: why, ...proof } } : { refused: "code" };
}
export const revealDriverBank = (client: LiveClient, driverId: string, body: RevealBody): Promise<FullBank> => client.post<FullBank>(`${pathOf(driverId)}/reveal`, body);

const REFUSALS: Readonly<Record<string, BankDetailsWord>> = {
  super_admin_only: "superOnly",
  invalid_totp_code: "wrongCode",
  totp_not_enrolled: "notEnrolled",
  sign_in_locked: "locked",
  reveal_limit: "revealLimit",
  reason_required: "reasonNeeded",
  bank_storage_unavailable: "storageOff",
};
/** The word for a refusal of the reveal; null = the usual error text is shown. */
export const bankDetailsRefusal = (error: unknown): BankDetailsWord | null => (error instanceof ApiError && error.reason && Object.hasOwn(REFUSALS, error.reason) ? REFUSALS[error.reason]! : null);
