import { contractAtLeast } from "../dispatch/rideCheckServer.ts";
import type { BankPayoutsWord } from "./bankPayoutsWords.ts";
import { countryOfStandard, liveDocumentOf, readDraft, unpublishedKeys, type ConfigHttp, type Doc, type Draft } from "./configDocs.ts";
import { switchCodeOf } from "./twoFactor.ts";

/**
 * The switch for bank payouts per zone (contract v0.18.271 and v0.18.272, contract.json#bankPayouts):
 * DriverAppConfig.bankPayouts { on }, missing = off, the country's Standard is not used. The page shows the live value
 * the server has and never one of its own: a value that could not be read is not shown as off and cannot be changed.
 * The server decides who may change it; these checks only keep the page from asking for what it would refuse.
 */

/** The first contract version whose server has the switch and lets only a Super admin change it. */
export const BANK_PAYOUTS_SINCE = "0.18.272";

/**
 * read: the live value. unread: the server's value is not known. no_server: this server has no switch.
 * standard: the zone has no settings of its own, so it is off. draft_waiting: other saved changes of this zone wait to
 * be published and would go live with the switch.
 */
export type BankPayoutsRead =
  | { state: "read"; on: boolean }
  | { state: "draft_waiting"; on: boolean }
  | { state: "unread" }
  | { state: "no_server" }
  | { state: "standard" };

/** The stored switch: missing = off; null = something that is neither on nor off. */
function storedOn(document: Doc): boolean | null {
  const part = document["bankPayouts"];
  if (part === undefined) return false;
  if (typeof part !== "object" || part === null || Array.isArray(part)) return null;
  const on = (part as { on?: unknown }).on;
  if (on === undefined) return false;
  return typeof on === "boolean" ? on : null;
}

/** `live`: the zone's newest published document, null = it has none of its own, undefined = it could not be read. */
export function bankPayoutsOf(draft: Draft | null, live: Doc | null | undefined, serverContract: string | null | undefined): BankPayoutsRead {
  if (typeof serverContract !== "string" || !contractAtLeast(serverContract, "0.0.0")) return { state: "unread" };
  if (!contractAtLeast(serverContract, BANK_PAYOUTS_SINCE)) return { state: "no_server" };
  if (live === undefined) return { state: "unread" };
  if (!draft || draft.usesStandard === true || live === null) return { state: "standard" };
  const on = storedOn(live);
  if (on === null) return { state: "unread" };
  return unpublishedKeys(draft.document, live).length ? { state: "draft_waiting", on } : { state: "read", on };
}

/** Reads the zone's value from the server. Never throws and never writes: a failed read is "unread". */
export async function loadBankPayouts(http: ConfigHttp, zoneId: string): Promise<BankPayoutsRead> {
  if (countryOfStandard(zoneId)) return { state: "standard" };
  try {
    const [contract, draft, live] = await Promise.all([
      http.serverContract ? http.serverContract() : null,
      readDraft(http, "driver_app_config", zoneId),
      liveDocumentOf(http, "driver_app_config", zoneId),
    ]);
    return bankPayoutsOf(draft, live, contract);
  } catch {
    return { state: "unread" };
  }
}

export function bankPayoutsEditable(read: BankPayoutsRead, role: string | null | undefined): boolean {
  return read.state === "read" && role === "super";
}

export type BankPayoutsChange = { on: boolean; note: string; proof: { totpCode: string } | { recoveryCode: string } };
export type BankPayoutsAnswer = { ok: BankPayoutsChange } | { refused: "not_editable" | "same" | "reason" | "code" };

/** What a Super admin asked for, checked before anything is sent. */
export function bankPayoutsRequest({ read, role, on, reason, code }: { read: BankPayoutsRead; role: string | null | undefined; on: boolean; reason: string; code: string }): BankPayoutsAnswer {
  if (read.state !== "read" || !bankPayoutsEditable(read, role)) return { refused: "not_editable" };
  if (read.on === on) return { refused: "same" };
  const note = reason.trim();
  if (note.length < 3 || note.length > 300) return { refused: "reason" };
  const proof = switchCodeOf(code, false);
  return proof ? { ok: { on, note, proof } } : { refused: "code" };
}

const REFUSALS: Readonly<Record<string, { status: number; word: BankPayoutsWord }>> = {
  super_admin_only: { status: 403, word: "superOnly" },
  bank_payouts_publish_only: { status: 409, word: "publishOnly" },
  invalid_totp_code: { status: 403, word: "wrongCode" },
  totp_not_enrolled: { status: 403, word: "notEnrolled" },
  sign_in_locked: { status: 429, word: "locked" },
  reason_required: { status: 400, word: "reasonNeeded" },
};

/** The word for a refusal of the server; null = not one of the switch's own, the usual error text is shown. */
export function bankPayoutsRefusal(error: unknown): BankPayoutsWord | null {
  const { status, reason } = (error ?? {}) as { status?: number; reason?: string | null };
  const known = reason && Object.hasOwn(REFUSALS, reason) ? REFUSALS[reason] : undefined;
  return known && known.status === status ? known.word : null;
}
