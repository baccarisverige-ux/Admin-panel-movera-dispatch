/**
 * Contract v0.18.193 (contract.json#diagnosticTrace.admin_panel; owner 2026-11-29 "add log for admin itself! Make it clear
 * separation for each app and admin panel"): the admin panel's own bug log, same design as the apps. The last 300 safe
 * events (screens as route templates, buttons as their data-command id, API calls as method + route template + status +
 * ms, errors as their type name only) in memory and in localStorage; sent as kind trace, reason error, app admin, to
 * POST /telemetry/traces on a window error, an unhandled rejection, a render error or a failed admin API action, and while
 * the per-person switch is on (every N minutes, when the tab is hidden). Never a message, a stack, a body, a name or an
 * e-mail: only allow-listed names and short tokens pass.
 */
export type AdminTraceEvent = { t: string; m: number; a: string; n: string; f?: Record<string, string | number | boolean> };

const AREAS: Record<string, readonly string[]> = {
  app: ["start", "resumed", "hidden"],
  screen: ["shown"],
  action: ["tap"],
  net: ["call", "error"],
  error: ["window_error", "unhandled_rejection", "render_error", "api_error"],
  trace: ["sent"],
};
const FIELD_KEYS = new Set(["route", "method", "status", "ms", "type", "kind", "result", "source", "state"]);
const TOKEN = /^[A-Za-z0-9_.:/-]{1,48}$/;
export const BUFFER_SIZE = 300;
export const MAX_BODY_BYTES = 49152;
const STORE_KEY = "movera-admin-trace";

/** A URL or path as a route template (no scheme, host, query; ids become :id), like the apps and the server. */
export function routeTemplate(raw: string): string {
  const path = raw.replace(/^[a-z]+:\/\/[^/]+/i, "").split("?")[0]!.split("#")[0]!;
  return path
    .split("/")
    .map((seg) => (/^\d+$/.test(seg) || (seg.length >= 6 && /\d/.test(seg)) || (seg.length >= 8 && seg.includes("_")) ? ":id" : seg))
    .join("/")
    .slice(0, 48);
}

/** True when a value may not be kept (e-mail, phone, coordinate, free text). */
export function unsafe(value: string): boolean {
  if (value.includes("@")) return true;
  const digits = value.replace(/\D/g, "").length;
  if (/^[+\d\s().-]+$/.test(value) && digits >= 8 && digits <= 15) return true;
  if (/^-?\d{1,3}\.\d{4,}$/.test(value)) return true;
  return !TOKEN.test(value);
}

export function scrubFields(raw: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (Object.keys(out).length >= 8) break;
    if (!FIELD_KEYS.has(key) || value === null || value === undefined) continue;
    if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "number" && Number.isInteger(value) && Math.abs(value) < 10_000_000) out[key] = value;
    else if (typeof value === "string") {
      if (key === "route" && /[\s,@]/.test(value)) continue;
      const v = key === "route" ? routeTemplate(value) : value;
      if (!unsafe(v)) out[key] = v;
    }
  }
  return out;
}

/** An error's type name only ("TypeError"), never its message. */
export function errorType(error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  return TOKEN.test(name) ? name : "Error";
}

export type TraceSwitchState = { enabled: boolean; on: boolean; until: string | null; everyMinutes: number };

export class AdminTrace {
  events: AdminTraceEvent[] = [];
  private readonly started: number;
  private lastSent: number | null = null;
  private sentHour: number[] = [];
  private skipUsed = false;
  private every: ReturnType<typeof setInterval> | null = null;
  switchState: TraceSwitchState = { enabled: true, on: false, until: null, everyMinutes: 10 };
  /** Sends one body (the live session's POST /telemetry/traces); null = demo or signed out: nothing leaves the tab. */
  sender: ((body: Record<string, unknown>) => Promise<unknown>) | null = null;
  /** v0.18.201 (contract.json#sentryTest.netErrors): called for every failed call; null = nothing. */
  netErrorHook: ((method: string, url: string, status: number | "offline") => void) | null = null;
  /** Bodies not sent yet (the outbox), kept in localStorage and sent again later. */
  outbox: Record<string, unknown>[] = [];

  private readonly clock: () => number;
  private readonly monotonic: () => number;
  private readonly storage: Pick<Storage, "getItem" | "setItem"> | null;

  constructor(
    clock: () => number = Date.now,
    monotonic: () => number = () => (typeof performance === "undefined" ? Date.now() : performance.now()),
    storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage(),
  ) {
    this.clock = clock;
    this.monotonic = monotonic;
    this.storage = storage;
    this.started = monotonic();
    try {
      const raw = this.storage?.getItem(STORE_KEY);
      const kept = raw ? (JSON.parse(raw) as { events?: unknown; outbox?: unknown }) : null;
      if (Array.isArray(kept?.events)) this.events = (kept.events as AdminTraceEvent[]).filter((e) => AREAS[e.a]?.includes(e.n)).slice(-BUFFER_SIZE);
      if (Array.isArray(kept?.outbox)) this.outbox = (kept.outbox as Record<string, unknown>[]).slice(-20);
    } catch {
      // Never shown and never fatal.
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(STORE_KEY, JSON.stringify({ events: this.events, outbox: this.outbox }));
    } catch {
      // Full or blocked storage: the trace stays in memory.
    }
  }

  record(area: string, name: string, fields: Record<string, unknown> = {}): void {
    if (!AREAS[area]?.includes(name)) return;
    const f = scrubFields(fields);
    this.events.push({ t: new Date(this.clock()).toISOString(), m: Math.max(0, Math.round(this.monotonic() - this.started)), a: area, n: name, ...(Object.keys(f).length ? { f } : {}) });
    if (this.events.length > BUFFER_SIZE) this.events.splice(0, this.events.length - BUFFER_SIZE);
    this.save();
  }

  screen(path: string): void {
    this.record("screen", "shown", { route: path });
  }

  action(command: string): void {
    this.record("action", "tap", { type: command });
  }

  /** An admin API call; a failed one (4xx except 401/404 reads, 5xx, offline) is an api_error and sends the trace. */
  net(method: string, url: string, status: number | "offline", ms: number): void {
    if (/\/telemetry\//.test(url)) return;
    const failed = status === "offline" || status >= 400;
    // v0.18.201 (contract.json#sentryTest.netErrors): the panel's Sentry network-error reporter, when set.
    if (failed) {
      try {
        this.netErrorHook?.(method, url, status);
      } catch {
        // the bug log never fails because of Sentry
      }
    }
    this.record("net", failed ? "error" : "call", { method: method.toUpperCase(), route: url, ms, ...(status === "offline" ? { result: "offline" } : { status }) });
    if (failed && method.toUpperCase() !== "GET" && status !== 401) {
      this.record("error", "api_error", { method: method.toUpperCase(), route: url, ...(status === "offline" ? { result: "offline" } : { status }) });
      void this.send("error", "api_error");
    }
  }

  /** A window error, unhandled rejection or render error: its type name only, then the trace goes. */
  error(kind: "window_error" | "unhandled_rejection" | "render_error", error: unknown): void {
    this.record("error", kind, { type: errorType(error) });
    void this.send("error", kind);
  }

  applySwitch(value: TraceSwitchState): void {
    this.switchState = value;
    if (this.every) clearInterval(this.every);
    this.every = null;
    if (this.onNow()) this.every = setInterval(() => (this.onNow() ? void this.send("switch", "every") : undefined), value.everyMinutes * 60_000);
  }

  onNow(): boolean {
    const s = this.switchState;
    return s.enabled && s.on && (s.until === null || Date.parse(s.until) > this.clock());
  }

  hidden(): void {
    this.record("app", "hidden");
    if (this.onNow()) void this.send("switch", "background");
  }

  /** The body (TelemetryTrace), cut to MAX_BODY_BYTES (oldest events first). */
  body(reason: string, detail?: string): Record<string, unknown> {
    let events = [...this.events];
    const make = () => ({ kind: "trace", app: "admin", platform: "web", reason, ...(detail && !unsafe(detail) ? { detail } : {}), events });
    let b = make();
    while (events.length && new TextEncoder().encode(JSON.stringify(b)).length > MAX_BODY_BYTES) {
      events = events.slice(Math.min(20, events.length));
      b = make();
    }
    return b;
  }

  /** Rate limit like the apps: 1 per 60 s (an error may skip the wait once), 20 per hour. True = handed to the sender. */
  async send(reason: "error" | "switch", detail?: string): Promise<boolean> {
    if (!this.switchState.enabled) return false;
    const now = this.clock();
    this.sentHour = this.sentHour.filter((t) => now - t < 3_600_000);
    if (this.sentHour.length >= 20) return false;
    if (this.lastSent !== null && now - this.lastSent < 60_000) {
      if (reason === "switch" || this.skipUsed) return false;
      this.skipUsed = true;
    } else this.skipUsed = false;
    this.lastSent = now;
    this.sentHour.push(now);
    this.outbox.push(this.body(reason, detail));
    if (this.outbox.length > 20) this.outbox.splice(0, this.outbox.length - 20);
    this.save();
    await this.flush();
    return true;
  }

  /** Sends what waits in the outbox, oldest first; one that fails stays for later. */
  private flushing: Promise<void> | null = null;

  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    const out = this.sender;
    if (!out) return;
    this.flushing = (async () => {
      while (this.outbox.length) {
        try {
          await out(this.outbox[0]!);
        } catch {
          return;
        }
        this.outbox.shift();
        this.save();
      }
    })().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }
}

function safeStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The panel's one trace. */
export const adminTrace = new AdminTrace();

/** window.onerror, unhandledrejection, hidden tab, and the buttons' data-command ids (one listener, capture phase). */
export function installAdminTrace(trace: AdminTrace = adminTrace, target: Window = window): void {
  trace.record("app", "start");
  target.addEventListener("error", (event) => trace.error("window_error", (event as ErrorEvent).error ?? event));
  target.addEventListener("unhandledrejection", (event) => trace.error("unhandled_rejection", (event as PromiseRejectionEvent).reason));
  target.document?.addEventListener("visibilitychange", () => (target.document.visibilityState === "hidden" ? trace.hidden() : trace.record("app", "resumed")));
  target.document?.addEventListener(
    "click",
    (event) => {
      const el = (event.target as Element | null)?.closest?.("[data-command]");
      const id = el?.getAttribute("data-command");
      if (id) trace.action(id);
    },
    true,
  );
}
