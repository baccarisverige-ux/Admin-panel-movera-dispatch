import { ApiError } from "../api/httpClient.ts";
import { tr } from "../i18n/index.ts";
import { newKey } from "./session.ts";

/**
 * L-ADMIN-MONEY-SENT-TWICE (CRITICAL, leading 11:59; supervisor's NO on #519) and L's NO on 7aa14640 ("WRONG AMOUNT").
 * A money command keeps ONE open request per command and target until the server gives a definite answer: the same
 * Idempotency-Key AND the same body (the server replays its first answer only for an identical body, movera-server
 * src/http/idempotency.ts). The open request is tied to its body:
 *   - a press with the same form (expectedVersion and secondFactor aside: a re-read and a code change them) within
 *     OPEN_MS sends the first request again, as it was: the money moves once;
 *   - a press whose form differs, or any press after OPEN_MS, sends NOTHING: it throws MoneyHeldError and the request
 *     waits in heldMoneyRequests() until the admin picks "send the earlier one again" (resendHeld: the first body, the
 *     first key; the done text says the amount sent) or "drop it" (dropHeld: the next press goes with a new key).
 * Kept for this browser tab (module memory): a re-read or a remount keeps it; a reload of the tab ends it.
 */
export const OPEN_MS = 15 * 60_000;

type Money = { amountMinor: number; currency: string };
type MoneyClient = { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T> };
type Open = { key: string; body: unknown; sig: string; path: string; at: number; client: MoneyClient; held: boolean };
const open = new Map<string, Open>();
const listeners = new Set<() => void>();
let clock: () => number = Date.now;

/** Tests only. */
export function setMoneyClock(next: () => number): void {
  clock = next;
}
/** Tests only: start from nothing. */
export function forgetMoneyKeys(): void {
  open.clear();
  notify();
}
function notify(): void {
  for (const listener of listeners) listener();
}
export function subscribeHeld(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The body without what a re-read or a second factor changes. */
function signature(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) return JSON.stringify(body ?? {});
  const rest: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  delete rest["expectedVersion"];
  delete rest["secondFactor"];
  return JSON.stringify(rest);
}
/** The amount a body sends, when it names one ({ amount: Money } or { amountMinor, currency }). */
export function amountOf(body: unknown): Money | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const a = b["amount"] as Record<string, unknown> | undefined;
  if (a && typeof a["amountMinor"] === "number" && typeof a["currency"] === "string") return { amountMinor: a["amountMinor"], currency: a["currency"] };
  if (typeof b["amountMinor"] === "number" && typeof b["currency"] === "string") return { amountMinor: b["amountMinor"], currency: b["currency"] };
  return null;
}

/**
 * Definite = the server decided: a 2xx, or a 4xx that is not 408, 429 or a reused key. No answer (0), a 5xx, 408, 429
 * and 409 idempotency_key_reused leave the request open.
 */
export function definiteAnswer(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status < 400 || error.status >= 500) return false;
  if (error.status === 408 || error.status === 429) return false;
  return error.reason !== "idempotency_key_reused";
}

/** A press that was stopped: an earlier request of this command got no answer, and this press is not the same one. */
export class MoneyHeldError extends Error {
  readonly intent: string;
  constructor(intent: string) {
    super(tr("An earlier request got no answer. Choose what to do with it in the box at the top first."));
    this.intent = intent;
  }
}

export type HeldRequest = { intent: string; path: string; amount: Money | null; at: number };
export function heldMoneyRequests(): HeldRequest[] {
  return [...open.entries()].filter(([, o]) => o.held).map(([intent, o]) => ({ intent, path: o.path, amount: amountOf(o.body), at: o.at }));
}

async function send<T>(intent: string, o: Open): Promise<T> {
  try {
    const answer = await o.client.post<T>(o.path, o.body, o.key);
    if (open.get(intent) === o) open.delete(intent);
    notify();
    return answer;
  } catch (error) {
    if (definiteAnswer(error) && open.get(intent) === o) open.delete(intent);
    notify();
    throw error;
  }
}

/**
 * POST a money command. `intent` names the command and its target (e.g. "refund:T2001"), never the amount.
 */
export async function moneyPost<T>(client: MoneyClient, intent: string, path: string, body: unknown): Promise<T> {
  const now = clock();
  const earlier = open.get(intent);
  if (earlier) {
    if (earlier.held || earlier.sig !== signature(body) || now - earlier.at > OPEN_MS) {
      earlier.held = true;
      notify();
      throw new MoneyHeldError(intent);
    }
    return send<T>(intent, earlier);
  }
  // The body is kept as a deep copy: sent again it gives the same JSON bytes (key order is kept).
  const fresh: Open = { key: newKey(), body: structuredClone(body ?? {}), sig: signature(body), path, at: now, client, held: false };
  open.set(intent, fresh);
  return send<T>(intent, fresh);
}

/** "Send the earlier one again": the first body with the first key. `amount` = what that request sends. */
export async function resendHeld(intent: string): Promise<{ answer: unknown; amount: Money | null }> {
  const o = open.get(intent);
  if (!o) return { answer: null, amount: null };
  const answer = await send<unknown>(intent, o);
  return { answer, amount: amountOf(o.body) };
}

/** "Drop it": the earlier request is forgotten here; the next press goes with a new key and its own body. */
export function dropHeld(intent: string): void {
  open.delete(intent);
  notify();
}
