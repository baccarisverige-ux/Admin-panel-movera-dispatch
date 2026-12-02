import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { DataTable } from "../ui/DataTable";
import { personText, SENTRY_SETTINGS_PATH, sentryIssuePath, sentryIssuesPath, type SentryApp, type SentryIssueDetail, type SentryIssuePage, type SentrySettings } from "./sentry";

/**
 * Contract v0.18.196 (contract.json#sentry; owner 2026-12-02 "add sentry log and for each app and admin and details of each
 * detected prob", "Owner + support role"): Crashes & errors › Sentry for the tab's app. The per-app switch, the issues (count,
 * users, last seen) and the details of one issue (latest events, top frames, steps before, the person). Read through the
 * server only. The server decides what the person line shows: "Rider #1234" for every admin; the first name and phone only
 * for the owner (super) and support; every detail view is logged there. Demo build: "not configured".
 */
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "—");

export function SentryIssues({ app }: { app: SentryApp }) {
  const live = useLiveSessionMaybe();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const settings = useQuery({
    queryKey: ["sentrySettings", live ? "live" : "demo"],
    queryFn: async (): Promise<SentrySettings> => (live ? live.client.json<SentrySettings>(SENTRY_SETTINGS_PATH) : { configured: false, apps: { rider: true, driver: true, admin: true } }),
  });
  const configured = settings.data?.configured === true;
  const issues = useQuery({
    queryKey: ["sentryIssues", app],
    enabled: Boolean(live) && configured,
    queryFn: async (): Promise<SentryIssuePage> => live!.client.json<SentryIssuePage>(sentryIssuesPath(app)),
    refetchInterval: 60_000,
  });
  const detail = useQuery({
    queryKey: ["sentryIssue", app, open],
    enabled: Boolean(live) && configured && open !== null,
    queryFn: async (): Promise<SentryIssueDetail> => live!.client.json<SentryIssueDetail>(sentryIssuePath(app, open!)),
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: async (on: boolean): Promise<SentrySettings> =>
      live!.client.json<SentrySettings>(SENTRY_SETTINGS_PATH, { method: "PUT", body: JSON.stringify({ apps: { [app]: on } }), idempotencyKey: crypto.randomUUID() }),
    onMutate: () => setFailed(false),
    onError: () => setFailed(true),
    onSuccess: (next) => queryClient.setQueryData(["sentrySettings", live ? "live" : "demo"], next),
  });
  const on = settings.data?.apps[app] ?? true;
  const items = issues.data?.items ?? [];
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
          <input type="checkbox" role="switch" data-command="admin.sentry.settings" checked={on} disabled={!live || save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
          <strong>{tr("Send to Sentry")}</strong>
        </label>
      ) : null}
      {settings.data && !on ? <small className="dx-warn">{tr("Off: this app sends nothing to Sentry.")}</small> : null}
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
                <button type="button" data-command="admin.errors.view" className="dash-btn small ghost" aria-expanded={open === i.issueId} onClick={() => setOpen(open === i.issueId ? null : i.issueId)}>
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
    </section>
  );
}
