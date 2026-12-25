import { ApiError } from "../api/httpClient.ts";
import type { LiveClient } from "./session.ts";

/** One payout by its id as a records list (the payout's own address, pages/RecordPage.tsx), as incidents.ts INCIDENT_BY_ID_LIST. */
export const PAYOUT_BY_ID_LIST = "payoutById:";

export type PayoutRead<T> = { kind: "found"; payout: T } | { kind: "missing" } | { kind: "unsupported" };

/**
 * v0.18.312 (contract.json#payoutById): GET /admin/payouts/{payoutId}, the list's row. "missing" = the server has no such
 * payout for this admin (unknown, or outside his zones: the same answer). "unsupported" = an older server without the
 * route: the page keeps to its list. Any other failure is thrown.
 */
export async function readPayoutById<T>(client: Pick<LiveClient, "json">, payoutId: string): Promise<PayoutRead<T>> {
  try {
    return { kind: "found", payout: await client.json<T>(`/admin/payouts/${encodeURIComponent(payoutId)}`) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { kind: error.reason === "payout_not_found" ? "missing" : "unsupported" };
    throw error;
  }
}
