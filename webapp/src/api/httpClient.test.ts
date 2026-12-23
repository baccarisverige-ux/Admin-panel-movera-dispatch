import { API_VERSION, ApiError, DEFAULT_MUTATION_TIMEOUT_MS, DEFAULT_READ_TIMEOUT_MS, ERROR_CODES, apiRequest, classifyStatus, parseErrorBody } from "./httpClient.ts";
import { contractJson } from "../contract/load.ts";

const assert = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};

assert(classifyStatus(409) === "Someone else changed this. Reload.", "409 is a conflict, not success");
assert(classifyStatus(0).includes("Offline"), "offline");

await apiRequest("", "/ready").then(
  () => {
    throw new Error("empty base should reject");
  },
  (error: unknown) => assert(error instanceof ApiError && /not connected/.test(error.message), "not connected"),
);

const conflict = await apiRequest("https://staging.example", "/ready", {}, async () => ({ ok: false, status: 409, json: async () => ({}) })).then(
  () => "ok",
  (error: unknown) => error,
);
assert(conflict instanceof ApiError && conflict.status === 409, "409 is not treated as success");

const ready = await apiRequest("https://staging.example", "/ready", {}, async () => ({
  ok: true,
  status: 200,
  json: async () => ({ currency: "SEK", timeZone: "Europe/Stockholm" }),
}));
assert((ready as { currency: string }).currency === "SEK", "ready body");

// Contract v0.3.0: error codes, error body and headers.
const contract = contractJson<{ errors: { codes: string[] }; headers: Record<string, string> }>("contract.json");
assert(JSON.stringify(ERROR_CODES) === JSON.stringify(contract.errors.codes), "error codes equal contract.json#errors.codes");
assert(API_VERSION === contract.headers["X-Api-Version"], "X-Api-Version equals the contract");

let seen: Headers | null = null;
const projection = { tripId: "T1", status: "arrived", version: 7 };
const stale = await apiRequest("https://staging.example", "/admin/trips/T1/cancel", { method: "POST", body: "{}", idempotencyKey: "cancel-T1-0000000001" }, async (_url, init) => {
  seen = new Headers(init?.headers);
  return { ok: false, status: 409, json: async () => ({ code: "version_mismatch", message: "Trip changed", requestId: "req-9", retryable: false, projection }) };
}).then(() => null, (error: unknown) => error);
assert(stale instanceof ApiError && stale.code === "version_mismatch" && stale.requestId === "req-9" && stale.retryable === false && stale.message === "Trip changed", "the error body is parsed");
assert(stale instanceof ApiError && JSON.stringify(stale.projection) === JSON.stringify(projection), "409 keeps the current projection for a rebase");
const sent = seen as Headers | null;
assert(sent?.get("Idempotency-Key") === "cancel-T1-0000000001" && sent.get("X-Api-Version") === "0.5" && (sent.get("X-Request-Id") ?? "").length > 0, "mutation headers");

let getHeaders: Headers | null = null;
await apiRequest("https://staging.example", "/admin/trips/T1", { requestId: "req-get-1" }, async (_url, init) => {
  getHeaders = new Headers(init?.headers);
  return { ok: true, status: 200, json: async () => ({}) };
});
const read = getHeaders as Headers | null;
assert(read?.get("X-Request-Id") === "req-get-1" && read.get("Idempotency-Key") === null && read.get("X-Api-Version") === "0.5", "reads carry the request id and version, no idempotency key");
// v0.18.226 (contract.json#documentNumbers.versionGate): every admin call declares the panel's contract version, so the
// server asks the typed numbers only from a panel that has the fields (reads and mutations alike).
const contractVersion = contractJson<{ version: string }>("contract.json").version;
assert(read?.get("X-Contract-Version") === contractVersion && sent?.get("X-Contract-Version") === contractVersion, "X-Contract-Version on every call");

let generated = "";
await apiRequest("https://staging.example", "/admin/trips/T1/no-show", { method: "POST" }, async (_url, init) => {
  generated = new Headers(init?.headers).get("Idempotency-Key") ?? "";
  return { ok: true, status: 200, json: async () => ({}) };
});
assert(generated.length >= 16 && generated.length <= 128, "a mutation without a key gets one of 16–128 chars");
const short = await apiRequest("https://staging.example", "/x", { method: "POST", idempotencyKey: "short" }, async () => ({ ok: true, status: 200, json: async () => ({}) })).then(() => null, (error: unknown) => error);
assert(short instanceof ApiError && short.code === "invalid_request", "a too-short key is refused before sending");

const html = await apiRequest("https://staging.example", "/x", {}, async () => ({ ok: false, status: 503, json: async () => { throw new Error("not json"); } })).then(() => null, (error: unknown) => error);
assert(html instanceof ApiError && html.code === "unavailable" && html.retryable && html.requestId, "a body that is not JSON falls back to the status");
assert(parseErrorBody({ code: "made_up", message: "x" }) === null && parseErrorBody({ code: "conflict", message: "x" })?.retryable === false, "only contract codes parse");

// Payout-mode hang (audits/payout-mode-hang-2026-12-19): a call the server never answers ends in a retryable error.
assert(DEFAULT_MUTATION_TIMEOUT_MS === 30_000 && DEFAULT_READ_TIMEOUT_MS === 20_000, "default timeouts: 30 s mutations, 20 s reads");
let hungSignal: AbortSignal | undefined;
const hung = await apiRequest("https://staging.example", "/admin/config/country_rules", { method: "PUT", body: "{}", timeoutMs: 20 }, (_url, init) => {
  hungSignal = init?.signal ?? undefined;
  return new Promise(() => {}); // ignores the signal and never answers
}).then(() => null, (error: unknown) => error);
assert(hung instanceof ApiError && hung.status === 0 && hung.retryable && /did not confirm/.test(hung.message) && hung.requestId, "a hung call times out as a retryable status-0 error");
assert(hungSignal?.aborted === true, "the timed-out fetch is aborted");

let fastInit: (RequestInit & { timeoutMs?: number }) | undefined;
const pending = new Set<unknown>();
const realSet = globalThis.setTimeout;
const realClear = globalThis.clearTimeout;
globalThis.setTimeout = ((fn: () => void, ms?: number) => { const id = realSet(fn, ms); pending.add(id); return id; }) as typeof setTimeout;
globalThis.clearTimeout = ((id: ReturnType<typeof setTimeout>) => { pending.delete(id); realClear(id); }) as typeof clearTimeout;
try {
  await apiRequest("https://staging.example", "/admin/trips/T1", { timeoutMs: 5_000 }, async (_url, init) => {
    fastInit = init as typeof fastInit;
    return { ok: true, status: 200, json: async () => ({}) };
  });
} finally {
  globalThis.setTimeout = realSet;
  globalThis.clearTimeout = realClear;
}
assert(pending.size === 0, "a fast answer leaves no pending timer");
assert(fastInit !== undefined && !("timeoutMs" in fastInit), "timeoutMs is not passed to fetch");

const callerAbort = new AbortController();
const aborted = apiRequest("https://staging.example", "/x", { signal: callerAbort.signal, timeoutMs: 5_000 }, (_url, init) => new Promise((_resolve, reject) => {
  init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
})).then(() => null, (error: unknown) => error);
callerAbort.abort();
const abortedError = await aborted;
assert(abortedError instanceof ApiError && abortedError.status === 0 && abortedError.message === classifyStatus(0), "a caller abort keeps the offline error");
const preAborted = new AbortController();
preAborted.abort();
let preSignal: AbortSignal | undefined;
await apiRequest("https://staging.example", "/x", { signal: preAborted.signal }, async (_url, init) => {
  preSignal = init?.signal ?? undefined;
  throw new Error("aborted");
}).catch(() => null);
assert(preSignal?.aborted === true, "an already-aborted caller signal aborts at once");

let uploadSignal: AbortSignal | null | undefined;
const upload = await apiRequest("https://staging.example", "/upload", { method: "POST", body: new FormData(), timeoutMs: 20 }, async (_url, init) => {
  uploadSignal = init?.signal;
  await new Promise((resolve) => realSet(resolve, 60));
  return { ok: true, status: 200, json: async () => ({ uploaded: true }) };
});
assert((upload as { uploaded: boolean }).uploaded === true && !uploadSignal?.aborted, "FormData uploads have no timeout");

console.log("http client ok");
