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

export type SentrySettings = { configured: boolean; apps: Record<SentryApp, boolean>; keepDays: number };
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

type SentryLib = { init: (options: Record<string, unknown>) => unknown; breadcrumbsIntegration?: (o: { dom: boolean }) => Integration; setUser?: (user: { id: string } | null) => unknown; close?: () => unknown };
let lib: SentryLib | null = null;

/**
 * Starts Sentry when the DSN is set and the server switch is on. Off (no DSN, switch off, switch not answered) = the
 * library is never loaded and nothing is sent. True = started.
 */
export async function startAdminSentry(deps: { dsn: string | undefined; release: string; environment?: string; readSwitch: () => Promise<boolean | null>; load: () => Promise<SentryLib> }): Promise<boolean> {
  if (lib) return true;
  const dsn = (deps.dsn ?? "").trim();
  if (!dsn) return false;
  let on: boolean | null;
  try {
    on = await deps.readSwitch();
  } catch {
    on = null;
  }
  if (on !== true) return false;
  try {
    const sentry = await deps.load();
    sentry.init(sentryOptions(dsn, deps.release, deps.environment, sentry) as unknown as Record<string, unknown>);
    lib = sentry;
    if (adminId) sentry.setUser?.({ id: adminId });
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
  let on: boolean | null;
  try {
    on = await deps.readSwitch();
  } catch {
    on = null;
  }
  if (on === false) {
    try {
      await lib.close?.();
    } catch {
      // never fatal
    }
    lib = null;
    return false;
  }
  return true;
}

/** Tests only. */
export function resetAdminSentryForTest(): void {
  lib = null;
  adminId = null;
}
