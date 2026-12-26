import { tr } from "../i18n/index.ts";
import { moneyPost } from "./moneyKey.ts";

/**
 * Contract 0.18.259 (contract.json#cleaningClaims.admin; owner decisions 185-188): the admin reads the claims
 * (finance.read), approves one with an amount (1..min(amountAsked, maxAmount)) or refuses it with a note (finance.edit).
 * Approve and refuse are money commands: one Idempotency-Key per claim until the server answers (moneyKey.ts).
 */
export const CLAIM_STATES = ["asked", "approved", "refused", "paid", "disagreed", "no_answer", "upheld"] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];
/** The states that wait for staff (the list's default view). */
/** The states in words. */
export const STATE_LABEL: Record<ClaimState, string> = {
  get asked() { return tr("Waiting for support"); },
  get approved() { return tr("Approved: waiting for the customer"); },
  get refused() { return tr("Refused"); },
  get paid() { return tr("Paid"); },
  get disagreed() { return tr("Customer does not agree"); },
  get no_answer() { return tr("No answer from the customer"); },
  get upheld() { return tr("Upheld"); },
};

export const waitingForStaff: ClaimState[] = ["asked", "disagreed", "no_answer"];

type Money = { amountMinor: number; currency: string };
export type ClaimPhoto = { photoId: string; url: string; expiresAt?: string };
export type CleaningClaim = {
  claimId: string; tripId: string; state: ClaimState; amountAsked: Money; amountApproved?: Money; words: string; photos: ClaimPhoto[];
  askedAt: string; decidedAt?: string; answerBy?: string; paidAt?: string; riderWords?: string; adminNote?: string;
  maxAmount?: Money; zoneId?: string; driverId?: string; driverFirstName?: string;
};

const isMoney = (v: unknown): v is Money => Boolean(v) && typeof (v as Money).amountMinor === "number" && typeof (v as Money).currency === "string";
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function claimOf(raw: unknown): CleaningClaim | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r["claimId"] !== "string" || typeof r["tripId"] !== "string" || !CLAIM_STATES.includes(r["state"] as ClaimState) || !isMoney(r["amountAsked"])) return null;
  const photos = Array.isArray(r["photos"]) ? (r["photos"] as unknown[]).filter((p): p is ClaimPhoto => Boolean(p) && typeof (p as ClaimPhoto).photoId === "string") : [];
  return {
    claimId: r["claimId"], tripId: r["tripId"], state: r["state"] as ClaimState, amountAsked: r["amountAsked"], words: str(r["words"]) ?? "", photos,
    askedAt: str(r["askedAt"]) ?? "",
    ...(isMoney(r["amountApproved"]) ? { amountApproved: r["amountApproved"] } : {}),
    ...(isMoney(r["maxAmount"]) ? { maxAmount: r["maxAmount"] } : {}),
    ...Object.fromEntries(["decidedAt", "answerBy", "paidAt", "riderWords", "adminNote", "zoneId", "driverId", "driverFirstName"].filter((k) => typeof r[k] === "string").map((k) => [k, r[k]])),
  };
}

export function claimsOf(body: unknown): { items: CleaningClaim[]; nextCursor: string | null } {
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const items = Array.isArray(b["items"]) ? (b["items"] as unknown[]).map(claimOf).filter((c): c is CleaningClaim => c !== null) : [];
  return { items, nextCursor: typeof b["nextCursor"] === "string" ? b["nextCursor"] : null };
}

export const decideAllowed = (state: ClaimState): boolean => waitingForStaff.includes(state);

/** The highest amount the admin may approve: min(amountAsked, maxAmount). */
export function approveMaxMinor(claim: CleaningClaim): number {
  return claim.maxAmount ? Math.min(claim.amountAsked.amountMinor, claim.maxAmount.amountMinor) : claim.amountAsked.amountMinor;
}

/** The photo's path for the admin's own signed-in read (the url is origin-relative, /api/v1/...). */
export function photoPath(photo: ClaimPhoto, claimId?: string): string {
  if (photo.url.startsWith("/api/v1/")) return photo.url.slice("/api/v1".length);
  return `/admin/cleaning-claims/${encodeURIComponent(claimId ?? "")}/photos/${encodeURIComponent(photo.photoId)}`;
}

export const listPath = (params: { state?: string; zoneId?: string; cursor?: string | null }): string => {
  const q = new URLSearchParams();
  if (params.state) q.set("state", params.state);
  if (params.zoneId) q.set("zoneId", params.zoneId);
  if (params.cursor) q.set("cursor", params.cursor);
  q.set("limit", "50");
  return `/admin/cleaning-claims?${q.toString()}`;
};

type PostClient = { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T> };

export async function approveClaim(client: PostClient, claimId: string, amountMinor: number, note: string): Promise<CleaningClaim | null> {
  const text = note.trim().slice(0, 500);
  const answer = await moneyPost<unknown>(client, `cleaning-claim:${claimId}`, `/admin/cleaning-claims/${encodeURIComponent(claimId)}/approve`, { amountMinor, ...(text ? { note: text } : {}) });
  return claimOf(answer);
}

export async function refuseClaim(client: PostClient, claimId: string, note: string): Promise<CleaningClaim | null> {
  const text = note.trim().slice(0, 500);
  if (!text) throw new Error(tr("Write a note: it is kept with the decision."));
  const answer = await moneyPost<unknown>(client, `cleaning-claim:${claimId}`, `/admin/cleaning-claims/${encodeURIComponent(claimId)}/refuse`, { note: text });
  return claimOf(answer);
}
