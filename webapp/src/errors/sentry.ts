import { allowBreadcrumb, allowEvent } from "./sentryAllow.ts";

/**
 * Contract v0.18.196 (contract.json#sentry; owner 2026-12-02 "Yes, add Sentry" (EU), "Owner + support role"): the admin
 * panel's own Sentry and the Crashes & errors › Sentry tab. The panel starts @sentry/react only when VITE_SENTRY_DSN is set
 * AND the server switch for the admin panel is on (GET /telemetry/sentry-switch?app=admin); the library is loaded on demand
 * (own chunk, the first load stays in its budget). Sentry gets user { id } and the tag role=admin only; every event,
 * transaction and breadcrumb goes through the scrubber, which also drops URL queries (search text). The switch is read
 * again when the tab is visible again (off closes Sentry). The issues are read through the server (GET /admin/sentry/{app}/issues…); the panel never calls Sentry's API.
 */
export type SentryApp = "rider" | "driver" | "admin";
export const SENTRY_APPS: readonly SentryApp[] = ["rider", "driver", "admin"];
export const SENTRY_SETTINGS_PATH = "/admin/sentry/settings";
export const SENTRY_SWITCH_PATH = "/telemetry/sentry-switch?app=admin";
/** opened = an admin opened the list (logged on the server); the automatic refresh sends no view. */
export const sentryIssuesPath = (app: SentryApp, cursor?: string, opened = false) => {
  const q = new URLSearchParams({ ...(cursor ? { cursor } : {}), ...(opened ? { view: "open" } : {}) }).toString();
  return `/admin/sentry/${app}/issues${q ? `?${q}` : ""}`;
};
export const sentryIssuePath = (app: SentryApp, issueId: string) => `/admin/sentry/${app}/issues/${encodeURIComponent(issueId)}`;

/** v0.18.201 (contract.json#sentryTest): one-shot test request per app (valid 10 minutes). */
export type SentryTest = { app: SentryApp; testId: string; requestedAt: string; expiresAt: string };
export type SentrySettings = { configured: boolean; apps: Record<SentryApp, boolean>; keepDays: number; netErrors?: Record<SentryApp, boolean>; tests?: Partial<Record<SentryApp, SentryTest>> };
/** v0.18.201: POST, role super only; 409 sentry_switch_off while the app is off. */
export const sentryTestPath = (app: SentryApp) => `/admin/sentry/${app}/test`;
/** v0.18.201 (contract.json#sentryTest.testMessage / netErrors.kinds): the only texts these events carry (allow.messages). */
export const SENTRY_TEST_MESSAGE = "Movera Sentry test";
export const SENTRY_NET_ERROR_MESSAGES = { timeout: "Network error: timeout", connection: "Network error: connection", tls: "Network error: tls", server: "Network error: server", other: "Network error: other" } as const;
export type SentryNetErrorKind = keyof typeof SENTRY_NET_ERROR_MESSAGES;
/** The switch answer { on, netErrors?, testId? }; netErrors and testId only count while on. */
export type SentrySwitchAnswer = { on: boolean; netErrors: boolean; testId: string | null };
export function parseSwitchAnswer(body: unknown): SentrySwitchAnswer | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { on?: unknown; netErrors?: unknown; testId?: unknown };
  const on = b.on === true;
  return { on, netErrors: on && b.netErrors === true, testId: on && typeof b.testId === "string" && /^[0-9a-f]{16}$/.test(b.testId) ? b.testId : null };
}
/** Arrived = an issue titled exactly the test text, seen at or after the request. */
export const testArrived = (items: readonly SentryIssue[], requestedAt: string): SentryIssue | undefined =>
  items.find((i) => i.title === SENTRY_TEST_MESSAGE && Date.parse(i.lastSeen) >= Date.parse(requestedAt));
export const SENTRY_VIEWS_PATH = "/admin/sentry/views?limit=100";
export type SentryView = { viewId: string; adminId: string; adminRole: string; app: SentryApp; issueId: string; persons: string[]; revealed: boolean; viewedAt: string };
export type SentryViewPage = { items: SentryView[]; nextCursor: string | null };
export type SentryIssue = { issueId: string; shortId?: string; title: string; culprit?: string; level?: string; status?: string; count: number; userCount: number; firstSeen?: string; lastSeen: string };
export type SentryIssuePage = { items: SentryIssue[]; nextCursor: string | null };
export type SentryPerson = { role: SentryApp; subjectId: string; label: string; firstName?: string; phone?: string };
export type SentryEvent = { eventId: string; at: string; message?: string; release?: string; platform?: string; os?: string; device?: string; frames: string[]; breadcrumbs: string[]; person?: SentryPerson };
export type SentryIssueDetail = { issue: SentryIssue; events: SentryEvent[] };

/** "Rider #1234" for every admin; the first name and phone only when the server sent them (roles super and support). */
export const personText = (p: SentryPerson) => [p.label, p.firstName, p.phone].filter(Boolean).join(" · ");

/** The options of Sentry.init (contract.json#sentry.options): no default PII, traces 0.1, the scrubber as beforeSend. */
type Integration = { name: string };
/** The signed-in admin's id (set before or after the library loads); the only user field Sentry gets. */
let adminId: string | null = null;
export function sentryOptions(dsn: string, release: string, environment = "test", lib?: { breadcrumbsIntegration?: (o: { dom: boolean }) => Integration }) {
  return {
    // No DOM click / key breadcrumbs (they hold aria-label / title / alt text, e.g. a rider's name).
    ...(lib?.breadcrumbsIntegration
      ? { integrations: (defaults: Integration[]) => [...defaults.filter((i) => i.name !== "Breadcrumbs"), lib.breadcrumbsIntegration!({ dom: false })] }
      : {}),
    dsn,
    release,
    environment,
    sendDefaultPii: false,
    // sendDefaultPii has no effect in @sentry/react 11: dataCollection is what turns the collection off.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    // Tracing off (Fable round 4): no transactions, no spans; the hooks drop any that still come.
    tracesSampleRate: 0,
    ignoreSpans: [/.*/],
    initialScope: { tags: { role: "admin" } },
    // Allowlist, deny by default (contract.json#sentry.allow): the event is rebuilt from the allowed fields only.
    beforeSend: (event: Record<string, unknown>) => allowEvent(event, "admin", adminId),
    beforeSendTransaction: () => null,
    beforeBreadcrumb: (crumb: Record<string, unknown>) => allowBreadcrumb(crumb),
  };
}

type SentryLib = {
  init: (options: Record<string, unknown>) => unknown; breadcrumbsIntegration?: (o: { dom: boolean }) => Integration; setUser?: (user: { id: string } | null) => unknown; close?: () => unknown;
  captureMessage?: (message: string, level?: "info" | "warning") => unknown; addBreadcrumb?: (crumb: Record<string, unknown>) => unknown;
};
let lib: SentryLib | null = null;
/** v0.18.201: the test ids already sent in this tab (never the same test twice) and the switch's netErrors. */
const sentTests = new Set<string>();
let netErrorsOn = false;
const netLast = new Map<SentryNetErrorKind, number>();
let netSent: number[] = [];
let clockMs: () => number = () => Date.now();

/** v0.18.201: one "Movera Sentry test" event per new testId, only while the panel's Sentry is started. True = sent now. */
export function sendAdminSentryTest(testId: string | null): boolean {
  if (!lib || !testId || sentTests.has(testId)) return false;
  sentTests.add(testId);
  try {
    lib.captureMessage?.(SENTRY_TEST_MESSAGE, "info");
  } catch {
    // never fatal
  }
  return true;
}

/** contract.json#sentryTest.netErrors.kindRule for the panel: HTTP 5xx = server, no answer = connection; else nothing. */
export const netErrorKind = (status: number | "offline"): SentryNetErrorKind | null => (status === "offline" ? "connection" : status >= 500 && status <= 599 ? "server" : null);

/**
 * v0.18.201 (contract.json#sentryTest.netErrors): a handled network error of an admin API call, only while Sentry is
 * started and the switch said netErrors; at most 1 per kind per 5 minutes and 10 per hour (dropped, not queued). Sends one
 * http breadcrumb (method, status, the path without query; the allowlist makes it a route template) and the fixed text.
 */
export function reportAdminNetError(method: string, url: string, status: number | "offline"): boolean {
  if (!lib || !netErrorsOn) return false;
  const kind = netErrorKind(status);
  if (!kind) return false;
  const now = clockMs();
  const last = netLast.get(kind);
  if (last !== undefined && now - last < 5 * 60_000) return false;
  netSent = netSent.filter((t) => now - t < 3_600_000);
  if (netSent.length >= 10) return false;
  netLast.set(kind, now);
  netSent.push(now);
  try {
    lib.addBreadcrumb?.({ category: "http", type: "http", data: { method: method.toUpperCase(), url: url.split("?")[0]!.split("#")[0], ...(typeof status === "number" ? { status_code: status } : {}) } });
    lib.captureMessage?.(SENTRY_NET_ERROR_MESSAGES[kind], "warning");
  } catch {
    // never fatal
  }
  return true;
}

/** After every switch answer while started: the netErrors flag and the one-shot test. */
function applyAnswer(answer: SentrySwitchAnswer | null): void {
  if (!answer) return;
  netErrorsOn = Boolean(lib) && answer.netErrors;
  if (lib) sendAdminSentryTest(answer.testId);
}
const asAnswer = (v: SentrySwitchAnswer | boolean | null): SentrySwitchAnswer | null => (v === null ? null : typeof v === "boolean" ? { on: v, netErrors: false, testId: null } : v);

/**
 * Starts Sentry when the DSN is set and the server switch is on. Off (no DSN, switch off, switch not answered) = the
 * library is never loaded and nothing is sent. True = started.
 */
export async function startAdminSentry(deps: { dsn: string | undefined; release: string; environment?: string; readSwitch: () => Promise<SentrySwitchAnswer | boolean | null>; load: () => Promise<SentryLib> }): Promise<boolean> {
  if (lib) return true;
  // v0.18.201 (contract.json#sentryTest.dsnCheck): spaces and line breaks around the DSN are trimmed.
  const dsn = (deps.dsn ?? "").replace(/\s+/g, "");
  if (!dsn) return false;
  let answer: SentrySwitchAnswer | null;
  try {
    answer = asAnswer(await deps.readSwitch());
  } catch {
    answer = null;
  }
  if (answer?.on !== true) return false;
  try {
    const sentry = await deps.load();
    sentry.init(sentryOptions(dsn, deps.release, deps.environment, sentry) as unknown as Record<string, unknown>);
    lib = sentry;
    if (adminId) sentry.setUser?.({ id: adminId });
    applyAnswer(answer);
    return true;
  } catch {
    return false;
  }
}

/** The signed-in admin's internal id only (never the name or e-mail); null on sign-out. */
export function setSentryAdmin(id: string | null): void {
  adminId = id;
  lib?.setUser?.(id ? { id } : null);
}

/** When the tab is visible again: the switch is read again; off closes Sentry at once, on starts it if it was not. */
export async function recheckAdminSentry(deps: Parameters<typeof startAdminSentry>[0]): Promise<boolean> {
  if (!lib) return startAdminSentry(deps);
  let answer: SentrySwitchAnswer | null;
  try {
    answer = asAnswer(await deps.readSwitch());
  } catch {
    answer = null;
  }
  if (answer?.on === false) {
    netErrorsOn = false;
    try {
      await lib.close?.();
    } catch {
      // never fatal
    }
    lib = null;
    return false;
  }
  applyAnswer(answer);
  return true;
}

/** Tests only. */
export function resetAdminSentryForTest(clock?: () => number): void {
  lib = null;
  adminId = null;
  sentTests.clear();
  netErrorsOn = false;
  netLast.clear();
  netSent = [];
  clockMs = clock ?? (() => Date.now());
}
