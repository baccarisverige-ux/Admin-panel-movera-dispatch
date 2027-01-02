/**
 * The live admin session (contract v0.5.1 §9): sign-in with e-mail and password, a rotating refresh token, sign-out
 * and `fetch` with the bearer token. Tokens live in memory and sessionStorage (never localStorage, never in a URL).
 * On a 401 the client refreshes once and retries; a failed refresh signs out. No React here: session.test.ts drives
 * it with a fake fetch.
 */
import { adminTrace } from "../errors/adminTrace.ts";
import { ApiError, apiFetch, type ApiRequestInit, type FetchLike, type FetchResponse } from "../api/httpClient.ts";
import type { AdminMe, AdminSession } from "./types.ts";
import { SETTLE_PATH, isMoneyCall, isMoneyKey, setMoneyOwner } from "./moneyKey.ts";

export const LIVE_SESSION_KEY = "movera-admin-live-session";
const API_PREFIX = "/api/v1";

export type LiveSessionState = { accessToken: string; refreshToken: string; expiresAt: number; admin: AdminMe };

/**
 * ORDER 29 (OWASP Session Management: nothing of an ended session is carried into the next one). A call of an ended sign-in
 * is refused as signed out. `answered`: the server had answered a command; its money request is settled, its answer is not
 * handed on.
 */
export class SignInEnded extends ApiError {
  readonly answered: boolean;
  constructor(answered = false) {
    super(401, "Sign in again.", { code: "unauthenticated", retryable: false });
    this.answered = answered;
  }
}

type StorageLike = { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void; removeItem: (key: string) => void };

type Options = {
  baseUrl: string;
  fetchImpl?: FetchLike;
  storage?: StorageLike | null;
  now?: () => number;
  /** Called when the session ends by itself (a refresh that failed, a 401 after it). */
  onSignedOut?: (reason: "refresh_failed" | "sign_out") => void;
};

function defaultStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

function isAdminMe(value: unknown): value is AdminMe {
  if (!value || typeof value !== "object") return false;
  const raw = value as Record<string, unknown>;
  return typeof raw.adminId === "string" && typeof raw.email === "string" && typeof raw.name === "string" && typeof raw.role === "string" && Array.isArray(raw.permissions) && Boolean(raw.scope);
}

function isSession(value: unknown): value is AdminSession {
  if (!value || typeof value !== "object") return false;
  const raw = value as Record<string, unknown>;
  return typeof raw.accessToken === "string" && typeof raw.refreshToken === "string" && isAdminMe(raw.admin);
}

export type LiveClient = ReturnType<typeof createLiveClient>;

export function createLiveClient(options: Options) {
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const now = options.now ?? (() => Date.now());
  const base = resolveBase(options.baseUrl);
  let state: LiveSessionState | null = restore();
  setMoneyOwner(state?.admin.adminId ?? null);
  let refreshing: Promise<boolean> | null = null;
  /** Counts the sign-ins: each sign-in and each sign-out starts a new one, a renewal does not. */
  let signInNo = 0;
  const listeners = new Set<(state: LiveSessionState | null) => void>();

  function restore(): LiveSessionState | null {
    try {
      const raw = storage?.getItem(LIVE_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<LiveSessionState>;
      if (typeof parsed.accessToken !== "string" || typeof parsed.refreshToken !== "string" || !isAdminMe(parsed.admin)) return null;
      return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken, expiresAt: Number(parsed.expiresAt) || 0, admin: parsed.admin };
    } catch {
      return null;
    }
  }

  function setState(next: LiveSessionState | null): void {
    state = next;
    setMoneyOwner(next?.admin.adminId ?? null);
    try {
      if (next) storage?.setItem(LIVE_SESSION_KEY, JSON.stringify(next));
      else storage?.removeItem(LIVE_SESSION_KEY);
    } catch {
      // Blocked storage: the session then lives in memory for this page only.
    }
    for (const listener of listeners) listener(next);
  }

  /** Another sign-in, or none: what is still on its way belongs to the old one and ends with it. */
  function startSignIn(next: LiveSessionState | null): void {
    signInNo += 1;
    refreshing = null;
    inFlight.clear();
    setState(next);
  }

  function fromSession(session: AdminSession): LiveSessionState {
    return { accessToken: session.accessToken, refreshToken: session.refreshToken, expiresAt: now() + session.expiresIn * 1000, admin: session.admin };
  }

  /** An unauthenticated call of /admin/auth/*: no bearer, no refresh. */
  async function authCall(path: string, body: unknown): Promise<AdminSession> {
    const result = await apiFetch(base, `${API_PREFIX}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, fetchImpl).then((response) => response.json());
    if (!isSession(result)) throw new ApiError(0, "The server's session payload is not an AdminSession.", { code: "internal", retryable: false });
    return result;
  }

  /**
   * Page audit 2026-11-01 (401s after ~20 min on trips, drivers, config): a refresh that failed for a passing reason
   * (Render cold start 502/503, a timeout, a dropped connection) used to sign the admin out, so every later call
   * answered 401. Only the server refusing the refresh token (400/401/403) ends the session now; a passing failure
   * keeps the tokens, the call fails once and the next call refreshes again.
   */
  function refreshRefused(error: unknown): boolean {
    if (!(error instanceof ApiError)) return false;
    return error.status === 400 || error.status === 401 || error.status === 403 || (error.status === 0 && error.code === "internal");
  }

  async function refreshOnce(): Promise<boolean> {
    if (refreshing) return refreshing;
    const token = state?.refreshToken;
    if (!token) return false;
    const own = signInNo;
    let renewal: Promise<boolean> | null = null;
    renewal = (async () => {
      try {
        const session = await authCall("/admin/auth/refresh", { refreshToken: token });
        if (own !== signInNo) return false;
        if (session.admin.adminId === state?.admin.adminId) setState(fromSession(session));
        else startSignIn(fromSession(session)); // another admin's: a new sign-in, nothing of the old one goes on under it
        return true;
      } catch (error) {
        if (own !== signInNo || !refreshRefused(error)) return false;
        // Another client of this tab may have rotated the token meanwhile: keep its newer session.
        if (state && state.refreshToken !== token) return true;
        startSignIn(null);
        options.onSignedOut?.("refresh_failed");
        return false;
      } finally {
        if (refreshing === renewal) refreshing = null;
      }
    })();
    refreshing = renewal;
    return renewal;
  }

  /** Refreshes a little before the access token runs out, so calls do not go out with a dead token (no 401 storm). */
  const EARLY_REFRESH_MS = 30_000;
  async function freshToken(): Promise<string | null> {
    if (state && state.expiresAt > 0 && now() >= state.expiresAt - EARLY_REFRESH_MS) await refreshOnce();
    return state?.accessToken ?? null;
  }

  function withAuth(init: ApiRequestInit, token: string): ApiRequestInit {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body !== undefined && typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return { ...init, headers };
  }

  /** `own`: the sign-in the page was opened under. The call goes, goes again after a 401 and gives its answer only while that one lasts. */
  async function fetchAuthed(path: string, init: ApiRequestInit = {}, own = signInNo): Promise<FetchResponse> {
    const ended = () => own !== signInNo;
    if (ended()) throw new SignInEnded();
    if (!state) throw new ApiError(401, "Sign in again.", { code: "unauthenticated", retryable: false });
    const url = `${API_PREFIX}${path}`;
    const method = (init.method ?? "GET").toUpperCase();
    // The key is fixed before the first attempt, so a retry after a refresh is the same command to the server.
    const noKey = path === SETTLE_PATH; // contract.json#settleRequestKey: asking again is safe
    const idempotencyKey = noKey ? undefined : (init.idempotencyKey ?? (method === "GET" || method === "HEAD" ? undefined : newKey()));
    // Supervisor's NO on 2e842038 (L-ADMIN-MONEY-SENT-TWICE): a money command goes only with a key kept by moneyKey.ts
    // (one per command until the server answers). Any other key here would move money again on a second press.
    if (isMoneyCall(method, path, bodyOf(init.body)) && !isMoneyKey(idempotencyKey)) {
      throw new ApiError(0, "This money command was not sent: it has no kept key. Reload the page and try again.", { code: "internal", retryable: false });
    }
    const request = { ...init, method, idempotencyKey, noKey };
    const sent = await freshToken();
    if (!sent || ended()) throw new SignInEnded();
    // v0.18.193 (contract.json#diagnosticTrace.admin_panel): every call is traced (method, route template, status, ms).
    const started = Date.now();
    const traced = <T,>(p: Promise<T>): Promise<T> =>
      p.then(
        (r) => {
          adminTrace.net(method, url, (r as { status?: number }).status ?? 200, Date.now() - started);
          return r;
        },
        (e: unknown) => {
          if (!(e instanceof ApiError && e.status === 401)) adminTrace.net(method, url, e instanceof ApiError ? e.status : "offline", Date.now() - started);
          throw e;
        },
      );
    try {
      const response = await traced(apiFetch(base, url, withAuth(request, sent), fetchImpl));
      if (ended()) throw new SignInEnded(method !== "GET");
      return response;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401 || ended()) throw error;
      // A 401 that comes back after another call already refreshed is retried with the new token, without a
      // second refresh (each refresh rotates the token; a lost rotation would end the session).
      const refreshed = state && state.accessToken !== sent ? true : await refreshOnce();
      if (!refreshed || !state || ended()) throw error;
      const response = await apiFetch(base, url, withAuth(request, state.accessToken), fetchImpl);
      if (ended()) throw new SignInEnded(method !== "GET");
      return response;
    }
  }

  async function read<T>(path: string, init: ApiRequestInit, own: number): Promise<T> {
    const response = await fetchAuthed(path, init, own);
    if (response.status === 204) return undefined as T;
    const body = (await response.json()) as T;
    if (own !== signInNo) throw new SignInEnded((init.method ?? "GET").toUpperCase() !== "GET");
    return body;
  }

  // 503 proof 2026-11-06 (Rules plan/FIX-503-ADMIN-BURST-2026-11-06.md): bursts of the same list read (1200+ GET /admin/payments
  // in 25 s) filled the server's database pool. A GET that is already running for the same path is joined, not sent again.
  // Only plain GETs without a body or an abort signal are joined (a caller that may abort keeps its own call).
  const inFlight = new Map<string, Promise<unknown>>();
  function json<T>(path: string, init: ApiRequestInit = {}, own = signInNo): Promise<T> {
    const shareable = (init.method ?? "GET").toUpperCase() === "GET" && init.body == null && !init.signal;
    if (!shareable || own !== signInNo) return read<T>(path, init, own);
    const running = inFlight.get(path);
    if (running) return running as Promise<T>;
    const call = read<T>(path, init, own).finally(() => {
      if (inFlight.get(path) === call) inFlight.delete(path);
    });
    inFlight.set(path, call);
    return call;
  }

  /** Everything that goes with the sign-in; `own` = which one it belongs to. */
  const calls = (own: () => number) => ({
    /**
     * One authenticated call: contract headers (apiFetch) plus Authorization: Bearer. A 401 refreshes the token once
     * and retries; when the refresh fails the session is cleared and the 401 is thrown.
     */
    fetch: (path: string, init: ApiRequestInit = {}) => fetchAuthed(path, init, own()),
    json: <T,>(path: string, init: ApiRequestInit = {}) => json<T>(path, init, own()),

    /** Finder D4: the admin events stream signs with a fresh token and renews it once after a 401. */
    accessToken: async (): Promise<string | null> => {
      const mine = own();
      const token = mine === signInNo ? await freshToken() : null;
      return mine === signInNo ? token : null;
    },
    refresh: async (): Promise<boolean> => (own() === signInNo ? refreshOnce() : false),
    /** True when the sign-in this page was opened under is over: nothing it still wants to send goes. */
    ended: (): boolean => own() !== signInNo,

    /** A mutation body as JSON with a fresh Idempotency-Key (uuid), or the given one (money commands: moneyKey.ts). */
    post<T>(path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
      return json<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body), idempotencyKey: idempotencyKey ?? newKey() }, own());
    },

    /** PUT with a JSON body and a fresh Idempotency-Key, or the given one (the config drafts, contract §6). */
    put<T>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
      return json<T>(path, { method: "PUT", body: JSON.stringify(body), idempotencyKey: idempotencyKey ?? newKey() }, own());
    },

    /** DELETE with a fresh Idempotency-Key (v0.18.6: /admin/dispatch/* items, ?expectedVersion= in the path). */
    del<T>(path: string): Promise<T> {
      return json<T>(path, { method: "DELETE", idempotencyKey: newKey() }, own());
    },

    /** PATCH with a JSON body and a fresh Idempotency-Key (v0.18.0: PATCH /admin/vehicles/{vehicleId}). */
    patch<T>(path: string, body: unknown): Promise<T> {
      return json<T>(path, { method: "PATCH", body: JSON.stringify(body), idempotencyKey: newKey() }, own());
    },

    async me(): Promise<AdminMe> {
      const me = await json<unknown>("/admin/auth/me", {}, own());
      if (!isAdminMe(me)) throw new ApiError(0, "The server's /me payload is not an AdminMe.", { code: "internal", retryable: false });
      if (state) setState({ ...state, admin: me });
      return me;
    },

    /**
     * contract v0.16.1 §9: saves the signed-in admin's own panel language (null = country default) and keeps the
     * server's AdminMe, so the panel switches at once and the choice stays after reload, sign-in and on other devices.
     */
    async updateMyLanguage(language: "en" | "fr" | "sv" | null): Promise<AdminMe> {
      const me = await json<unknown>("/admin/auth/me", { method: "PATCH", body: JSON.stringify({ language }), idempotencyKey: newKey() }, own());
      if (!isAdminMe(me)) throw new ApiError(0, "The server's /me payload is not an AdminMe.", { code: "internal", retryable: false });
      if (state) setState({ ...state, admin: me });
      return me;
    },

    /** A document file as a Blob with its media type, fetched with the bearer token (never a token in a URL). */
    async blob(path: string): Promise<{ blob: Blob; mediaType: string }> {
      const mine = own();
      const response = await fetchAuthed(path, { timeoutMs: 120_000 }, mine); // CSV exports, invoices, documents: 2-minute limit
      if (!response.blob) throw new ApiError(0, "The response has no body.", { code: "internal", retryable: false });
      const blob = await response.blob();
      if (mine !== signInNo) throw new SignInEnded();
      return { blob, mediaType: response.headers?.get("Content-Type") ?? blob.type ?? "" };
    },
  });

  const client = {
    state: () => state,
    admin: () => state?.admin ?? null,
    baseUrl: base,
    subscribe(listener: (state: LiveSessionState | null) => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /**
     * v0.18.226 (contract.json#adminTwoFactor.signIn): the second step travels in the same call (totpCode or
     * recoveryCode). 401 totp_required / totp_enrol_required are thrown as ApiError for the sign-in page to read.
     */
    async signIn(email: string, password: string, second: { totpCode?: string; recoveryCode?: string } = {}): Promise<AdminMe & { recoveryCodesLeft?: number }> {
      const session = await authCall("/admin/auth/sign-in", { email: email.trim(), password, ...second });
      startSignIn(fromSession(session));
      const left = (session as { recoveryCodesLeft?: unknown }).recoveryCodesLeft;
      return typeof left === "number" ? { ...session.admin, recoveryCodesLeft: left } : session.admin;
    },

    /**
     * v0.18.226 (adminTwoFactor.enrolToken): the forced enrol, with the 10-minute enrol token instead of a session.
     * The confirm answers the session AND the recovery codes; the page shows the codes first, then adopts the session.
     */
    async enrolStartWithToken(token: string): Promise<unknown> {
      const response = await apiFetch(base, `${API_PREFIX}/admin/auth/totp/enrol`, withAuth({ method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, token), fetchImpl);
      return response.json();
    },
    async enrolConfirmWithToken(token: string, code: string): Promise<{ session: AdminSession; recoveryCodes: string[] }> {
      const response = await apiFetch(base, `${API_PREFIX}/admin/auth/totp/enrol/confirm`, withAuth({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }, token), fetchImpl);
      const body = (await response.json()) as Record<string, unknown>;
      const codes = Array.isArray(body.recoveryCodes) ? body.recoveryCodes.filter((c): c is string => typeof c === "string") : [];
      if (!isSession(body) || codes.length === 0) throw new ApiError(0, "The server's answer is not a session.", { code: "internal", retryable: false });
      return { session: body, recoveryCodes: codes };
    },
    /** Signs in with a session the forced enrol answered (after the recovery codes were shown). */
    adoptSession(session: AdminSession): AdminMe {
      startSignIn(fromSession(session));
      return session.admin;
    },

    /** The setup link's token (contract §9): who it is for, or the server's error (expired, used). */
    async checkSetupLink(setupToken: string): Promise<{ email: string; name: string; expiresAt: string }> {
      const response = await apiFetch(base, `${API_PREFIX}/admin/auth/setup-password/check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ setupToken }) }, fetchImpl);
      return (await response.json()) as { email: string; name: string; expiresAt: string };
    },

    /** Chooses the first password with the setup link's token; the answer is a session, so the admin is signed in. */
    async setupPassword(setupToken: string, password: string): Promise<AdminMe> {
      const session = await authCall("/admin/auth/setup-password", { setupToken, password });
      startSignIn(fromSession(session));
      return session.admin;
    },

    /** Revokes the session on the server (204, idempotent) and forgets the tokens whatever the server answers. */
    async signOut(): Promise<void> {
      const token = state?.accessToken;
      startSignIn(null);
      options.onSignedOut?.("sign_out");
      if (!token) return;
      try {
        await apiFetch(base, `${API_PREFIX}/admin/auth/sign-out`, withAuth({ method: "POST" }, token), fetchImpl);
      } catch {
        // The tokens are already gone here; a failed revoke changes nothing for the panel.
      }
    },

    ...calls(() => signInNo),
  };
  type PageClient = typeof client & { bound: () => PageClient };
  let forPage: { no: number; page: PageClient } | null = null;
  /** The client as a page holds it: bound to the sign-in of now, the same one until that ends (LiveSessionContext). */
  const bound = (): PageClient => {
    const no = signInNo;
    if (forPage?.no !== no) forPage = { no, page: { ...client, ...calls(() => no), bound } };
    return forPage.page;
  };
  return { ...client, bound };
}

/** "" (VITE_ADMIN_API=http, same origin) becomes the page's origin, so the dev proxy and a same-host deployment work. */
export function resolveBase(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/$/, "");
  if (trimmed) return trimmed;
  return typeof location !== "undefined" && location.origin && location.origin !== "null" ? location.origin : "";
}

function bodyOf(body: unknown): unknown {
  if (typeof body !== "string") return undefined;
  try { return JSON.parse(body) as unknown; } catch { return undefined; }
}

export function newKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** Whether the admin has been idle long enough to sign out (idleTimeoutSeconds, 5–240 minutes; default 900 s). */
export function idleExpired(lastActivityMs: number, nowMs: number, idleTimeoutSeconds: number): boolean {
  const seconds = Number.isFinite(idleTimeoutSeconds) && idleTimeoutSeconds > 0 ? idleTimeoutSeconds : 900;
  return nowMs - lastActivityMs >= seconds * 1000;
}
