/**
 * Contract v0.18.193 (contract.json#diagnosticTrace; owner 2026-11-29 "Could u add log in different area all kind to find
 * bugs?", "I want bug log for each functionality of both apps", a global on/off switch next to the per-person one): the
 * apps' bug traces. GET /admin/traces lists them, newest first; GET /admin/traces/{traceId} is one timeline; GET/PUT
 * /admin/traces/settings holds the global switch, keep days (1-30), every N minutes and the default hours; GET/PUT/DELETE
 * /admin/traces/switches/{actor}/{subjectId} is the per-person switch. Reading: any signed-in admin; changing:
 * settings.publish. The traces hold no names, phones, e-mails, free text or places (the apps and the server scrub them).
 */
export type TraceApp = "driver" | "rider" | "admin";
export type TraceReason = "error" | "suspicious" | "switch";
export type TraceArea = "app" | "screen" | "action" | "online" | "sound" | "push" | "realtime" | "ride" | "net" | "perm" | "trace" | "error";

export type TraceSummary = {
  traceId: string;
  app: TraceApp;
  actor: TraceApp;
  subjectId: string;
  person: string;
  reason: TraceReason;
  detail?: string;
  platform?: string;
  appVersion?: string;
  eventCount: number;
  receivedAt: string;
  /** The crash group this error trace belongs to (Crashes & errors row → its timeline). */
  errorId?: string;
};
export type TraceEvent = { t: string; m: number; a: TraceArea; n: string; f?: Record<string, string | number | boolean> };
export type TracePage = { items: TraceSummary[]; nextCursor: string | null };
export type Trace = { summary: TraceSummary; events: TraceEvent[] };
/** enabled = the master switch; apps = one switch per tab (owner: "clear separation for each app and admin panel"). */
export type TraceSettings = { enabled: boolean; apps: Record<TraceApp, boolean>; keepDays: number; everyMinutes: number; defaultHours: number };
export type TracePersonSwitch = { actor: TraceApp; subjectId: string; on: boolean; until: string | null };
/** other = only the traces that are not app crashes (suspicious, switch; the admin panel's own errors too). */
export type TraceFilters = { app?: TraceApp; reason?: TraceReason; subjectId?: string; errorId?: string; other?: boolean };

export const TRACE_APPS: readonly TraceApp[] = ["rider", "driver", "admin"];
export const TRACE_REASONS: readonly TraceReason[] = ["error", "suspicious", "switch"];
/** The contract's area order (contract.json#diagnosticTrace.areas). */
export const TRACE_AREAS: readonly TraceArea[] = ["app", "screen", "action", "online", "sound", "push", "realtime", "ride", "net", "perm", "trace", "error"];
export const TRACE_DEFAULTS: TraceSettings = { enabled: true, apps: { rider: true, driver: true, admin: true }, keepDays: 30, everyMinutes: 10, defaultHours: 24 };
export const TRACE_LIMITS = { keepDays: [1, 30], everyMinutes: [1, 60], defaultHours: [1, 168] } as const;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The list's query: at most 100, only the filters that are set (a person id that is not a wire id is left out). */
export function tracesPath(filters: TraceFilters): string {
  const query = new URLSearchParams({ limit: "100" });
  if (filters.app) query.set("app", filters.app);
  if (filters.reason) query.set("reason", filters.reason);
  const person = filters.subjectId?.trim();
  if (person && ID.test(person)) query.set("subjectId", person);
  if (filters.errorId && ID.test(filters.errorId)) query.set("errorId", filters.errorId);
  if (filters.other) query.set("other", "true");
  return `/admin/traces?${query.toString()}`;
}
export const tracePath = (id: string) => `/admin/traces/${encodeURIComponent(id)}`;
export const traceSwitchPath = (actor: TraceApp, subjectId: string) => `/admin/traces/switches/${actor}/${encodeURIComponent(subjectId)}`;
export const TRACE_SETTINGS_PATH = "/admin/traces/settings";

/** A settings value inside its limits (a typed number out of range is refused, never sent). */
export function settingProblem(key: keyof typeof TRACE_LIMITS, value: number): boolean {
  const [min, max] = TRACE_LIMITS[key];
  return !Number.isInteger(value) || value < min || value > max;
}

/** The events of a timeline, filtered by area (none chosen = all), in the order they happened (monotonic ms). */
export function timeline(events: readonly TraceEvent[], areas: ReadonlySet<TraceArea>): TraceEvent[] {
  return [...events].filter((e) => areas.size === 0 || areas.has(e.a)).sort((a, b) => a.m - b.m);
}

/** "+1.2 s" from the first event of the trace; "+0 ms" for it. */
export function offsetText(first: number, m: number): string {
  const d = Math.max(0, m - first);
  return d < 1000 ? `+${d} ms` : `+${(d / 1000).toFixed(1)} s`;
}

/** The fields of an event as one short line ("source=tap · file=radar_on_clean.mp3"). */
export function fieldsText(f: TraceEvent["f"]): string {
  return Object.entries(f ?? {})
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(" · ");
}

/** True for the events that point at a bug (an error call or the suspicious marker); the viewer marks them. */
export const isAlarm = (e: TraceEvent) => (e.a === "net" && e.n === "error") || (e.a === "trace" && e.n === "suspicious");

/**
 * The demo build's traces and switches (example data only, no real person): one store per tab, so a switch or a setting
 * stays until a reload, like the live server would.
 */
export function createDemoTraces(now: () => number = Date.now) {
  const at = (s: number) => new Date(Date.UTC(2026, 10, 29, 9, 41, 0) + s * 1000).toISOString();
  const radar: TraceEvent[] = [
    { t: at(0), m: 120400, a: "online", n: "go_online_tap", f: { source: "tap" } },
    { t: at(1), m: 121800, a: "online", n: "online", f: { source: "timer" } },
    { t: at(1), m: 121810, a: "sound", n: "play", f: { file: "radar_on_clean.mp3", caller: "OnlineSwitchSound" } },
    { t: at(2), m: 122300, a: "net", n: "call", f: { method: "POST", route: "/api/v1/driver/availability", status: 200, ms: 180 } },
    { t: at(40), m: 160000, a: "app", n: "paused" },
    { t: at(600), m: 720000, a: "app", n: "resumed" },
    { t: at(600), m: 720050, a: "screen", n: "shown", f: { route: "/home" } },
    { t: at(600), m: 720300, a: "realtime", n: "event", f: { type: "offerCreated", tripId: "h:3fa1c2d9", index: 14 } },
    { t: at(601), m: 721180, a: "sound", n: "play", f: { file: "radar_on_clean.mp3", caller: "AppTones" } },
    { t: at(601), m: 721190, a: "sound", n: "player_state", f: { file: "radar_on_clean.mp3", state: "playing" } },
    { t: at(601), m: 721191, a: "trace", n: "suspicious", f: { kind: "radar_on_no_tap", sinceResumeMs: 1141 } },
    { t: at(602), m: 722000, a: "net", n: "error", f: { method: "GET", route: "/api/v1/driver/profile", result: "timeout", ms: 10000 } },
  ];
  const ride: TraceEvent[] = [
    { t: at(0), m: 5000, a: "screen", n: "shown", f: { route: "/select-ride" } },
    { t: at(1), m: 6200, a: "net", n: "call", f: { method: "POST", route: "/api/v1/quotes", status: 201, ms: 340 } },
    { t: at(1), m: 6201, a: "ride", n: "quote", f: { result: "ok", status: 201 } },
    { t: at(4), m: 9000, a: "ride", n: "book", f: { result: "ok", status: 201 } },
    { t: at(30), m: 35000, a: "realtime", n: "event", f: { type: "driverAssigned", tripId: "h:91be07aa", index: 3 } },
    { t: at(300), m: 305000, a: "ride", n: "cancel", f: { result: "failed", status: 409 } },
  ];
  const crash: TraceEvent[] = [
    { t: at(0), m: 900, a: "screen", n: "shown", f: { route: "/trip" } },
    { t: at(1), m: 1500, a: "realtime", n: "event", f: { type: "tripUpdated", tripId: "h:91be07aa", index: 7 } },
    { t: at(2), m: 2600, a: "net", n: "error", f: { method: "GET", route: "/api/v1/trips/:id", status: 503, ms: 820 } },
    { t: at(2), m: 2610, a: "ride", n: "status", f: { result: "failed", status: 503 } },
  ];
  const admin: TraceEvent[] = [
    { t: at(0), m: 100, a: "app", n: "start" },
    { t: at(1), m: 1400, a: "screen", n: "shown", f: { route: "/dispatch" } },
    { t: at(5), m: 5200, a: "action", n: "tap", f: { type: "dispatch_save" } },
    { t: at(6), m: 6100, a: "net", n: "error", f: { method: "PUT", route: "/api/v1/admin/config/driver/drafts/:id", status: 500, ms: 240 } },
    { t: at(6), m: 6101, a: "error", n: "api_error", f: { method: "PUT", route: "/api/v1/admin/config/driver/drafts/:id", status: 500 } },
  ];
  const traces: Trace[] = [
    { summary: { traceId: "5e2b8c1d-4a3f-4b6e-9c7d-0e1f2a3b4c5d", app: "driver", actor: "driver", subjectId: "drv_demo_2", person: "h:0c4e19a7", reason: "error", platform: "android", appVersion: "1.4.2", eventCount: crash.length, receivedAt: at(3), errorId: "ERR-1001" }, events: crash },
    { summary: { traceId: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a", app: "admin", actor: "admin", subjectId: "adm_demo_1", person: "h:7f3a2b10", reason: "error", detail: "api_error", platform: "web", eventCount: admin.length, receivedAt: at(7) }, events: admin },
    { summary: { traceId: "8b0e2c6e-5d1b-4f7a-9a51-1f3c2d4e5f60", app: "driver", actor: "driver", subjectId: "drv_demo_1", person: "h:5d2c90e1", reason: "suspicious", detail: "radar_on_no_tap", platform: "ios", appVersion: "1.0.0", eventCount: radar.length, receivedAt: at(603) }, events: radar },
    { summary: { traceId: "1c7f9a20-3b4d-4e5f-8a6b-7c8d9e0f1a2b", app: "rider", actor: "rider", subjectId: "rdr_demo_1", person: "h:a07e4b33", reason: "error", platform: "android", appVersion: "1.0.0", eventCount: ride.length, receivedAt: at(306) }, events: ride },
  ];
  let settings: TraceSettings = { ...TRACE_DEFAULTS, apps: { ...TRACE_DEFAULTS.apps } };
  const switches = new Map<string, string>();
  return {
    list(filters: TraceFilters): TracePage {
      const person = filters.subjectId?.trim();
      return {
        items: traces
          .map((t) => t.summary)
          .filter(
            (s) =>
              (!filters.app || s.app === filters.app) &&
              (!filters.reason || s.reason === filters.reason) &&
              (!person || s.subjectId === person) &&
              (!filters.errorId || s.errorId === filters.errorId) &&
              (!filters.other || s.reason !== "error" || s.app === "admin"),
          ),
        nextCursor: null,
      };
    },
    get(id: string): Trace {
      const found = traces.find((t) => t.summary.traceId === id);
      if (!found) throw new Error("not_found");
      return found;
    },
    settings: () => settings,
    putSettings(patch: Partial<Omit<TraceSettings, "apps">> & { apps?: Partial<TraceSettings["apps"]> }): TraceSettings {
      settings = { ...settings, ...patch, apps: { ...settings.apps, ...(patch.apps ?? {}) } };
      return settings;
    },
    switchOf(actor: TraceApp, subjectId: string): TracePersonSwitch {
      const until = switches.get(`${actor}:${subjectId}`);
      const on = until !== undefined && Date.parse(until) > now();
      return { actor, subjectId, on, until: on ? until! : null };
    },
    switchOn(actor: TraceApp, subjectId: string, hours = settings.defaultHours): TracePersonSwitch {
      switches.set(`${actor}:${subjectId}`, new Date(now() + hours * 3_600_000).toISOString());
      return this.switchOf(actor, subjectId);
    },
    switchOff(actor: TraceApp, subjectId: string): TracePersonSwitch {
      switches.delete(`${actor}:${subjectId}`);
      return this.switchOf(actor, subjectId);
    },
  };
}
