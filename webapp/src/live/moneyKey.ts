import { ApiError } from "../api/httpClient.ts";
import { newKey } from "./session.ts";

/**
 * L-ADMIN-MONEY-SENT-TWICE (CRITICAL, leading 11:59; supervisor's NO on #519). A money command (refund, driver pay,
 * wallet credit, driver bonus, payout, approvals, …) keeps ONE request per command and target until the server gives a
 * definite answer: the same Idempotency-Key AND the same body bytes. The server replays its first answer only for an
 * identical body (movera-server src/http/idempotency.ts), and a re-read of the ride changes expectedVersion, so the
 * first body is sent again as it was. A new request (new key, the form's new body) only after a definite answer.
 * Kept for this browser tab (module memory): a re-read or a remount of the page keeps it.
 */
type Pending = { key: string; body: unknown };
const pending = new Map<string, Pending>();

/** Tests only: start from nothing. */
export function forgetMoneyKeys(): void {
  pending.clear();
}

/**
 * Definite = the server decided: a 2xx, or a 4xx that is not 408, 429 or a reused key. No answer (0), a 5xx, 408, 429
 * and 409 idempotency_key_reused leave the first request open, to be sent again as it was.
 */
export function definiteAnswer(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status < 400 || error.status >= 500) return false;
  if (error.status === 408 || error.status === 429) return false;
  return error.reason !== "idempotency_key_reused";
}

type MoneyClient = { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T> };

/**
 * POST a money command. `intent` names the command and its target (e.g. "refund:T2001"), never the amount: while a
 * press is open the first body goes again, whatever the form says now.
 */
export async function moneyPost<T>(client: MoneyClient, intent: string, path: string, body: unknown): Promise<T> {
  // The first body is kept as a deep copy: sent again it gives the same JSON bytes (key order is kept).
  const open = pending.get(intent) ?? { key: newKey(), body: structuredClone(body ?? {}) };
  pending.set(intent, open);
  try {
    const answer = await client.post<T>(path, open.body, open.key);
    pending.delete(intent);
    return answer;
  } catch (error) {
    if (definiteAnswer(error)) pending.delete(intent);
    throw error;
  }
}
