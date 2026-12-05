import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { DataTable } from "../ui/DataTable";
import { ApiError } from "../api/httpClient";
import { personText, sendAdminSentryTest, SENTRY_SETTINGS_PATH, SENTRY_VIEWS_PATH, sentryIssuePath, sentryIssuesPath, sentryTestPath, testArrived, type SentryApp, type SentryIssueDetail, type SentryIssuePage, type SentrySettings, type SentryTest, type SentryViewPage } from "./sentry";

/**
 * Contract v0.18.196 (contract.json#sentry; owner 2026-12-02 "add sentry log and for each app and admin and details of each
 * detected prob", "Owner + support role"): Crashes & errors › Sentry for the tab's app. The per-app switch, the issues (count,
 * users, last seen) and the details of one issue (latest events, top frames, steps before, the person). Read through the
 * server only. The server decides what the person line shows: "Rider #1234" for every admin; the first name and phone only
 * for the owner (super) and support (support: only in their zones); every list and detail read is logged there, and each
 * open of the details is a new read (so a new log row). The switch and the view-log keep days need settings.publish ("Send network
 * errors": super only, v0.18.203); the
 * view log (newest first) needs audit.read. Demo build: "not configured".
 */
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "—");

export function SentryIssues({ app }: { app: SentryApp }) {
  const live = useLiveSessionMaybe();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  // Each open is a new read on the server (logged there): the open counter is part of the query key.
  const [opened, setOpened] = useState(0);
  const [showViews, setShowViews] = useState(false);
  const canEdit = Boolean(live?.can("settings.publish"));
  const canAudit = Boolean(live?.can("audit.read"));
  const [failed, setFailed] = useState(false);
  // v0.18.201 (contract.json#sentryTest; owner 2026-12-04): the owner's one-shot test event for this app.
  const isSuper = live?.admin?.role === "super";
  const [test, setTest] = useState<SentryTest | null>(null);
  const [testError, setTestError] = useState<"off" | "failed" | null>(null);
  const settings = useQuery({
    queryKey: ["sentrySettings", live ? "live" : "demo"],
    queryFn: async (): Promise<SentrySettings> => (live ? live.client.json<SentrySettings>(SENTRY_SETTINGS_PATH) : { configured: false, apps: { rider: false, driver: false, admin: false }, keepDays: 90 }),
  });
  const configured = settings.data?.configured === true;
  // The first read after the tab opens is the admin's open (logged); the 60 s refresh is not.
  const firstRead = useRef(true);
  const issues = useQuery({
    queryKey: ["sentryIssues", app],
    enabled: Boolean(live) && configured,
    gcTime: 0,
    queryFn: async (): Promise<SentryIssuePage> => {
      const opened = firstRead.current;
      firstRead.current = false;
      return live!.client.json<SentryIssuePage>(sentryIssuesPath(app, undefined, opened));
    },
    // While a test waits for its event: every 15 s (at most 10 minutes); else every minute.
    refetchInterval: () => (test && Date.now() < Date.parse(test.expiresAt) ? 15_000 : 60_000),
  });
  const detail = useQuery({
    queryKey: ["sentryIssue", app, open, opened],
    enabled: Boolean(live) && configured && open !== null,
    queryFn: async (): Promise<SentryIssueDetail> => live!.client.json<SentryIssueDetail>(sentryIssuePath(app, open!)),
    gcTime: 0,
  });
  const views = useQuery({
    queryKey: ["sentryViews"],
    enabled: Boolean(live) && canAudit && showViews,
    queryFn: async (): Promise<SentryViewPage> => live!.client.json<SentryViewPage>(SENTRY_VIEWS_PATH),
    gcTime: 0,
  });
  const save = useMutation({
    mutationFn: async (patch: { apps?: Partial<Record<SentryApp, boolean>>; keepDays?: number; netErrors?: Partial<Record<SentryApp, boolean>> }): Promise<SentrySettings> =>
      live!.client.json<SentrySettings>(SENTRY_SETTINGS_PATH, { method: "PUT", body: JSON.stringify(patch), idempotencyKey: crypto.randomUUID() }),
    onMutate: () => setFailed(false),
    onError: () => setFailed(true),
    onSuccess: (next) => queryClient.setQueryData(["sentrySettings", live ? "live" : "demo"], next),
  });
  const sendTest = useMutation({
    mutationFn: async (): Promise<SentryTest> => live!.client.json<SentryTest>(sentryTestPath(app), { method: "POST", idempotencyKey: crypto.randomUUID() }),
    onMutate: () => setTestError(null),
    onError: (e) => setTestError(e instanceof ApiError && e.reason === "sentry_switch_off" ? "off" : "failed"),
    onSuccess: (t) => {
      setTest(t);
      // The panel's own test goes at once from this tab (when its Sentry is started); its next switch check skips it.
      if (app === "admin") sendAdminSentryTest(t.testId);
      void issues.refetch();
    },
  });
  const on = settings.data?.apps[app] ?? false;
  const netOn = settings.data?.netErrors?.[app] ?? false;
  const items = issues.data?.items ?? [];
  const arrived = test ? testArrived(items, test.requestedAt) : undefined;
  const testExpired = test !== null && !arrived && Date.now() >= Date.parse(test.expiresAt);
  return (
    <section className="panel sentry-panel" aria-label={tr("Sentry")} data-testid="sentry-issues">
      <div className="page-heading">
        <div>
          <h3>{tr("Sentry")}</h3>
          <p className="dx-calm">{tr("Crashes, native crashes and app hangs that Sentry caught for this app, last seen first. Sentry gets only an internal user id and the role, never a name, phone, e-mail or address.")}</p>
        </div>
      </div>
      {settings.data ? (
        <label className="bt-switch">
          <input type="checkbox" role="switch" data-command="admin.sentry.settings" checked={on} disabled={!live || !canEdit || save.isPending} onChange={(e) => save.mutate({ apps: { [app]: e.target.checked } })} />
          <strong>{tr("Send to Sentry")}</strong>
        </label>
      ) : null}
      {settings.data ? (
        <label className="bt-switch">
          {/* v0.18.203 (owner 2026-12-05; contract.json#sentryTest.netErrors.permission): super only; the server answers 403 super_only otherwise. */}
          <input type="checkbox" role="switch" data-command="admin.sentry.settings" checked={netOn} disabled={!live || !isSuper || save.isPending} onChange={(e) => save.mutate({ netErrors: { [app]: e.target.checked } })} />
          <strong>{tr("Send network errors")}</strong>
        </label>
      ) : null}
      {settings.data ? <small className="dx-calm" data-testid="sentry-net-help">{tr("Each open app may send up to 10 events an hour. During an outage this can use a lot of your Sentry quota. Turn it on to investigate a problem, then turn it off.")}</small> : null}
      {settings.data && isSuper ? (
        <div className="sentry-test" data-testid="sentry-test">
          <button type="button" className="dash-btn small" data-command="admin.sentry.test" disabled={!live || sendTest.isPending} onClick={() => sendTest.mutate()}>{tr("Send test event")}</button>
          {testError === "off" ? <small role="alert" className="dx-warn">{tr("Turn Sentry on for the app first.")}</small> : null}
          {testError === "failed" ? <small role="alert" className="dx-warn">{tr("Could not save. Try again.")}</small> : null}
          {test && arrived ? <small role="status" className="dx-ok">{tr("Test event arrived")} · {when(arrived.lastSeen)}</small> : null}
          {test && !arrived && !testExpired ? <small role="status" className="dx-calm">{tr("Waiting for the test event…")}</small> : null}
          {testExpired ? <small role="status" className="dx-warn">{tr("No test event yet. The app must be open with Sentry on and its DSN set.")}</small> : null}
        </div>
      ) : null}
      {settings.data && !on ? <small className="dx-warn">{tr("Off: the app stops sending to Sentry the next time it starts or is opened again.")}</small> : null}
      {settings.data ? (
        <label className="bt-setting">
          <span>{tr("Keep the view log (days)")}</span>
          <input type="number" min={1} max={365} data-command="admin.sentry.settings" aria-label={tr("Keep the view log (days)")} disabled={!live || !canEdit} defaultValue={settings.data.keepDays} key={`keep-${settings.data.keepDays}`}
            onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= 365 && n !== settings.data?.keepDays) save.mutate({ keepDays: n }); }} />
        </label>
      ) : null}
      {failed ? <p role="alert" className="dx-warn">{tr("Could not save. Try again.")}</p> : null}
      {settings.isSuccess && !configured ? <p className="dx-calm" role="status">{tr("Sentry is not configured")}</p> : null}
      {issues.isError ? <p role="alert" className="dx-warn">{tr("Could not load Sentry. Try again.")}</p> : null}
      {configured && issues.isSuccess && items.length === 0 ? <p className="dx-calm">{tr("No issues")}</p> : null}
      {items.length ? (
        <DataTable
          head={[tr("Message"), tr("Occurrences"), tr("Users"), tr("First seen"), tr("Last seen"), tr("Action")]}
          rowIds={items.map((i) => i.issueId)}
          rows={items.map((i) => [
            { text: i.title, node: <span className="errors-message"><strong>{i.title}</strong>{i.culprit ? <code>{i.culprit}</code> : null}</span> },
            String(i.count),
            String(i.userCount),
            when(i.firstSeen),
            when(i.lastSeen),
            {
              text: "",
              node: (
                <button type="button" data-command="admin.errors.view" className="dash-btn small ghost" aria-expanded={open === i.issueId} onClick={() => { setOpened((n) => n + 1); setOpen(open === i.issueId ? null : i.issueId); }}>
                  {open === i.issueId ? tr("Hide details") : tr("Details")}
                </button>
              ),
            },
          ])}
        />
      ) : null}
      {open && detail.isPending ? <p className="state-line">{tr("Loading.")}</p> : null}
      {open && detail.isError ? <p role="alert" className="dx-warn">{tr("Could not load Sentry. Try again.")}</p> : null}
      {open && detail.data ? (
        <div className="sentry-detail" data-testid="sentry-detail">
          <h4>{tr("Latest events")}</h4>
          <small className="dx-calm">{tr("Name and phone are shown only to the owner and support; every view is logged.")}</small>
          <ol>
            {detail.data.events.map((e) => (
              <li key={e.eventId}>
                <p>
                  <time>{when(e.at)}</time> · {[e.release, e.platform, e.os, e.device].filter(Boolean).join(" · ")}
                  {e.person ? <> · <strong>{tr("Person")}: {personText(e.person)}</strong></> : null}
                </p>
                {e.message ? <p><strong>{e.message}</strong></p> : null}
                {e.frames.length ? <details><summary>{tr("Stack")}</summary><pre>{e.frames.join("\n")}</pre></details> : null}
                {e.breadcrumbs.length ? <details><summary>{tr("Steps before")}</summary><pre>{e.breadcrumbs.join("\n")}</pre></details> : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {canAudit ? (
        <div className="sentry-views">
          <button type="button" data-command="admin.errors.view" className="dash-btn small ghost" aria-expanded={showViews} onClick={() => setShowViews(!showViews)}>{tr("View log")}</button>
          {showViews && views.data ? (
            <DataTable
              head={[tr("Time"), tr("Admin"), tr("Role"), tr("App"), tr("Issue"), tr("Person"), tr("Name and phone shown")]}
              rowIds={views.data.items.map((v) => v.viewId)}
              rows={views.data.items.map((v) => [when(v.viewedAt), v.adminId, v.adminRole, v.app, v.issueId, v.persons.join(", "), v.revealed ? tr("Yes") : tr("No")])}
            />
          ) : null}
          {showViews && views.isError ? <p role="alert" className="dx-warn">{tr("Could not load Sentry. Try again.")}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
