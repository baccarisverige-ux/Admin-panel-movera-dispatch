import { CONTRACT_VERSION } from "../domain/contract.ts";
/** Error codes of contract v0.3.0 (contract.json#errors.codes). */
export const ERROR_CODES = ["invalid_request", "unauthenticated", "forbidden", "not_found", "otp_expired", "conflict", "invalid_transition", "version_mismatch", "documents_not_approved", "rate_limited", "unavailable", "internal", "upgrade_required"] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** The wire error body: { code, message, requestId, retryable, projection? }. */
export type ApiErrorBody = { code: ErrorCode; message: string; requestId: string; retryable: boolean; projection?: unknown; reason?: string; details?: string[] };

export const API_VERSION = "0.5";

export class ApiError extends Error {
  readonly status: number;
  /** Contract error code; derived from the HTTP status when the server sent no body. */
  readonly code: ErrorCode;
  readonly requestId: string | null;
  readonly retryable: boolean;
  /** The current resource on 409 version_mismatch / invalid_transition, so the screen can rebase. */
  readonly projection: unknown;
  /** Optional machine-readable detail under the code (snake_case, e.g. invalid_credentials, on_trip); never shown as is. */
  readonly reason: string | null;
  /** v0.10.1: the detail list (documents_not_approved: "<scope>:<type>" for each missing required document). */
  readonly details: readonly string[];
  /** Seconds from a Retry-After header on 429 / 503, when the server sent one. */
  readonly retryAfterSeconds: number | null;
  /** True when `message` is the server's own (English) sentence, not a text of this panel (live/format.ts errorText). */
  readonly serverMessage: boolean;

  constructor(status: number, message: string, body: Partial<ApiErrorBody> & { retryAfterSeconds?: number | null; serverMessage?: boolean } = {}) {
    super(message);
    this.status = status;
    this.code = body.code ?? codeForStatus(status);
    this.requestId = body.requestId ?? null;
    this.retryable = body.retryable ?? (status === 0 || status === 429 || status === 503);
    this.projection = body.projection;
    this.reason = body.reason ?? null;
    this.details = Array.isArray(body.details) ? body.details.filter((item): item is string => typeof item === "string") : [];
    this.retryAfterSeconds = body.retryAfterSeconds ?? null;
    this.serverMessage = body.serverMessage === true;
  }
}

const STATUS_TEXT: Record<number, string> = {
  401: "Sign in again.",
  403: "Your role cannot do that.",
  409: "Someone else changed this. Reload.",
  422: "That value was refused.",
  429: "Too many attempts. Wait.",
  503: "The service is unavailable.",
};

export function classifyStatus(status: number): string {
  if (status === 0) return "Offline. Nothing was saved.";
  return STATUS_TEXT[status] ?? `Request failed (${status}).`;
}

export function codeForStatus(status: number): ErrorCode {
  if (status === 0 || status === 502 || status === 503 || status === 504) return "unavailable";
  if (status === 400 || status === 422) return "invalid_request";
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 410) return "otp_expired";
  if (status === 429) return "rate_limited";
  return "internal";
}

/** Reads a contract error body; anything else (HTML, empty, wrong shape) gives null. */
export function parseErrorBody(value: unknown): ApiErrorBody | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.code !== "string" || !(ERROR_CODES as readonly string[]).includes(raw.code) || typeof raw.message !== "string") return null;
  return {
    code: raw.code as ErrorCode,
    message: raw.message,
    requestId: typeof raw.requestId === "string" ? raw.requestId : "",
    retryable: raw.retryable === true,
    ...("projection" in raw ? { projection: raw.projection } : {}),
    ...(typeof raw.reason === "string" ? { reason: raw.reason } : {}),
    ...(Array.isArray(raw.details) ? { details: raw.details.filter((item): item is string => typeof item === "string") } : {}),
  };
}

const MUTATIONS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export type FetchResponse = { ok: boolean; status: number; json: () => Promise<unknown>; headers?: { get(name: string): string | null }; blob?: () => Promise<Blob> };
export type FetchLike = (input: string, init?: RequestInit) => Promise<FetchResponse>;
/** Milliseconds before an unanswered call ends; omitted = the default for its method. Not sent to fetch. */
export type ApiRequestInit = RequestInit & { idempotencyKey?: string; /** A POST that takes no Idempotency-Key (contract.json#settleRequestKey). */ noKey?: boolean; requestId?: string; timeoutMs?: number };

/** A mutation the server has not confirmed after 30 s ends with a retryable error (payout-mode hang, 2026-12-19). */
export const DEFAULT_MUTATION_TIMEOUT_MS = 30_000;
/** A read (GET/HEAD) the server has not answered after 20 s ends with a retryable error. */
export const DEFAULT_READ_TIMEOUT_MS = 20_000;
export const TIMEOUT_MESSAGE = "The server did not confirm it in time.";

/** The response with json() and blob() that end after `limit` ms with the retryable time-out error. */
function withBodyLimit(response: FetchResponse, limit: number, controller: AbortController, requestId: string): FetchResponse {
  const limited = <T,>(read: () => Promise<T>) => () => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new ApiError(0, TIMEOUT_MESSAGE, { requestId, retryable: true }));
    }, limit);
    read().then((value) => { clearTimeout(timer); resolve(value); }, (error: unknown) => { clearTimeout(timer); reject(error); });
  });
  const blob = response.blob;
  return { ok: response.ok, status: response.status, headers: response.headers, json: limited(() => response.json()), ...(blob ? { blob: limited(() => blob.call(response)) } : {}) };
}

/** Reads a Retry-After header (seconds or an HTTP date) as whole seconds, or null. */
export function retryAfterSeconds(headers: { get(name: string): string | null } | undefined, nowMs = Date.now()): number | null {
  const raw = headers?.get("Retry-After");
  if (!raw) return null;
  if (/^\d+$/.test(raw.trim())) return Number(raw.trim());
  const at = Date.parse(raw);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - nowMs) / 1000));
}

/**
 * One HTTP call with the contract headers: X-Api-Version, X-Request-Id on every call and an
 * Idempotency-Key (16–128 chars) on every mutation (generated when the caller has none; pass the same key to retry).
 * A non-OK response throws ApiError carrying the server's { code, message, requestId, retryable, projection }.
 * Any header the caller passes (for example Authorization) is kept.
 */
export async function apiRequest(base: string, path: string, init: ApiRequestInit = {}, fetchImpl: FetchLike = fetch): Promise<unknown> {
  const response = await apiFetch(base, path, init, fetchImpl);
  return response.json();
}

/** Owner 2026-12-29 (layout/serverReach.ts): each call tells the "server is not answering" banner whether the server answered. */
type ReachReporter = (outcome: "answered" | "no_answer") => void;
let reachReporter: ReachReporter | null = null;
export function setReachReporter(reporter: ReachReporter | null): void {
  reachReporter = reporter;
}
const NO_ANSWER_STATUSES = new Set([502, 503, 504]);

/** The same call as apiRequest, giving back the OK response itself (for a 204 or a file body). */
export async function apiFetch(base: string, path: string, init: ApiRequestInit = {}, fetchImpl: FetchLike = fetch): Promise<FetchResponse> {
  if (!base.trim()) throw new ApiError(0, "Admin API is not connected.");
  const { idempotencyKey, noKey, requestId: givenRequestId, timeoutMs, ...rest } = init;
  const method = (rest.method ?? "GET").toUpperCase();
  const headers = new Headers(rest.headers);
  const requestId = givenRequestId ?? headers.get("X-Request-Id") ?? newId();
  headers.set("X-Api-Version", API_VERSION);
  headers.set("X-Contract-Version", CONTRACT_VERSION); // v0.18.226 documentNumbers.versionGate: ONLY admin #460 may add this (P1d)
  headers.set("X-Request-Id", requestId);
  if ((MUTATIONS.has(method) && !noKey) || idempotencyKey) {
    const key = idempotencyKey ?? headers.get("Idempotency-Key") ?? newId();
    if (key.length < 16 || key.length > 128) throw new ApiError(0, "Idempotency-Key must be 16 to 128 characters.", { code: "invalid_request", requestId, retryable: false });
    headers.set("Idempotency-Key", key);
  }
  // No timeout for uploads (FormData / Blob): a large file may honestly take longer.
  const upload = (typeof FormData !== "undefined" && rest.body instanceof FormData) || (typeof Blob !== "undefined" && rest.body instanceof Blob);
  const limit = upload ? null : (timeoutMs ?? (MUTATIONS.has(method) ? DEFAULT_MUTATION_TIMEOUT_MS : DEFAULT_READ_TIMEOUT_MS));
  const controller = new AbortController();
  const callerSignal = rest.signal;
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let response: FetchResponse;
  try {
    const call = fetchImpl(`${base.replace(/\/$/, "")}${path}`, { ...rest, method, headers, signal: controller.signal });
    if (limit === null) response = await call;
    else {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new Error("timeout"));
        }, limit);
      });
      call.catch(() => undefined); // a late rejection after the timeout is not unhandled
      response = await Promise.race([call, timeout]);
    }
  } catch {
    // A call the page cancelled itself (left the page) says nothing about the server.
    if (timedOut || !callerSignal?.aborted) reachReporter?.("no_answer");
    if (timedOut) throw new ApiError(0, TIMEOUT_MESSAGE, { requestId, retryable: true });
    throw new ApiError(0, classifyStatus(0), { requestId, retryable: true });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  reachReporter?.(NO_ANSWER_STATUSES.has(response.status) ? "no_answer" : "answered");
  // L-ADMIN-MONEY-SENT-TWICE: an answer whose body never ends times out too (the same limit, counted again from here).
  if (limit !== null) response = withBodyLimit(response, limit, controller, requestId);
  if (!response.ok) {
    const body = parseErrorBody(await response.json().catch(() => null));
    const echoed = response.headers?.get("X-Request-Id") ?? null;
    const retryAfter = retryAfterSeconds(response.headers);
    if (body) throw new ApiError(response.status, body.message, { ...body, requestId: body.requestId || echoed || requestId, retryAfterSeconds: retryAfter, serverMessage: true });
    throw new ApiError(response.status, classifyStatus(response.status), { requestId: echoed ?? requestId, retryAfterSeconds: retryAfter });
  }
  return response;
}
