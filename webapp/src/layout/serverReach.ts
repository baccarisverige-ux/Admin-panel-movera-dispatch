/**
 * Owner 2026-12-29 ("Only maybe the admin panel." then "Okay, do it."): the admin says on every page when the server is
 * not answering, and stops saying it by itself when it answers again. Admin only: drivers and riders never see it.
 *
 * Two signals feed it: every admin API call (api/httpClient.ts apiFetch reports "answered" or "no_answer"), and a light
 * GET /healthz (the server's liveness check, outside /api/v1, no token; movera-server src/app.ts "/healthz") every
 * HEARTBEAT_MS, so an admin who only watches a page also learns it. A call with no answer checks /healthz at once.
 * The banner shows after MISSES_TO_SHOW missed checks in a row (RETRY_MS apart), so one lost call is not an alarm;
 * the first answer (a check or any call) hides it.
 */
export const HEARTBEAT_MS = 15_000;
export const RETRY_MS = 5_000;
export const PROBE_TIMEOUT_MS = 5_000;
export const MISSES_TO_SHOW = 2;

export type ReachOutcome = "answered" | "no_answer";
export type ReachClock = { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };

const realClock: ReachClock = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** No answer (0: refused, offline, timed out) and gateway errors (the host says the server is not there) ask for a check. */
export function callOutcome(status: number): ReachOutcome {
  return status === 0 || status === 502 || status === 503 || status === 504 ? "no_answer" : "answered";
}

/** A /healthz answer counts unless it is a gateway error, or the server says its database is down (contract.json#health). */
export function healthAnswered(status: number, body: unknown): boolean {
  if (callOutcome(status) === "no_answer") return false;
  const database = body && typeof body === "object" ? (body as { database?: unknown }).database : undefined;
  return database !== "unavailable";
}

/** GET <base>/healthz; true when the server answered within `timeoutMs`. */
export async function probeHealth(base: string, fetchImpl: typeof fetch = (input, init) => fetch(input, init), timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${base.replace(/\/$/, "")}/healthz`, { signal: controller.signal, cache: "no-store" });
    const body = await response.json().catch(() => null);
    return healthAnswered(response.status, body);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export type ServerReach = {
  start(): void;
  stop(): void;
  report(outcome: ReachOutcome): void;
  down(): boolean;
  subscribe(listener: () => void): () => void;
};

export function createServerReach(probe: () => Promise<boolean>, clock: ReachClock = realClock): ServerReach {
  let running = false;
  let checking = false;
  let misses = 0;
  let isDown = false;
  let timer: unknown = null;
  const listeners = new Set<() => void>();

  const setDown = (value: boolean) => {
    if (value === isDown) return;
    isDown = value;
    listeners.forEach((listener) => listener());
  };
  const plan = (ms: number) => {
    if (timer !== null) clock.clear(timer);
    timer = running ? clock.set(() => { timer = null; void check(); }, ms) : null;
  };
  const answered = () => {
    misses = 0;
    setDown(false);
  };
  async function check() {
    if (!running || checking) return;
    checking = true;
    if (timer !== null) { clock.clear(timer); timer = null; }
    const ok = await probe().catch(() => false);
    checking = false;
    if (!running) return;
    if (ok) answered();
    else {
      misses += 1;
      if (misses >= MISSES_TO_SHOW) setDown(true);
    }
    plan(misses > 0 ? RETRY_MS : HEARTBEAT_MS);
  }

  return {
    start() {
      if (running) return;
      running = true;
      plan(misses > 0 ? RETRY_MS : HEARTBEAT_MS);
    },
    stop() {
      running = false;
      if (timer !== null) clock.clear(timer);
      timer = null;
    },
    report(outcome) {
      if (outcome === "answered") { answered(); return; }
      // Already counting misses: the planned retry decides; no extra check per failed call.
      if (running && misses === 0 && !checking) void check();
    },
    down: () => isDown,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
