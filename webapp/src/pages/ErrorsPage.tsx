import { lazy, Suspense, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { tr, trn, trx } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { DataTable } from "../ui/DataTable";
import {
  createDemoErrors,
  ERROR_KINDS,
  kindLabelKey,
  ERROR_PLATFORMS,
  ERROR_STATUSES,
  ERRORS_REFRESH_MS,
  errorsPath,
  sortNewest,
  versionsOf,
  type ErrorApp,
  type ErrorFilters,
  type ErrorGroup,
  type ErrorGroupPage,
  type ErrorKind,
  type ErrorPlatform,
  type ErrorStatus,
} from "../errors/errors";
import { moreNote } from "../live/listMore";
import { LoadMore } from "../live/ui";

/** v0.18.158: a group's reports load only when its detail is opened (own chunk). */
/** v0.18.193: the bug traces (own chunk). */
const BugTraces = lazy(() => import("../errors/BugTraces").then((module) => ({ default: module.BugTraces })));
const TraceSettingsCard = lazy(() => import("../errors/BugTraces").then((module) => ({ default: module.TraceSettingsCard })));
/** v0.18.196 (contract.json#sentry): the tab's Sentry issues (own chunk). */
const SentryIssues = lazy(() => import("../errors/SentryIssues").then((module) => ({ default: module.SentryIssues })));

/** v0.18.193 (owner 2026-11-29 "clear separation for each app and admin panel"): the three top-level tabs. */
type Tab = "rider" | "driver" | "admin";
const TABS: readonly Tab[] = ["rider", "driver", "admin"];
const tabLabel = (tab: Tab) => (tab === "rider" ? tr("Rider app") : tab === "driver" ? tr("Driver app") : tr("Admin panel"));
/** The crash groups of a tab: the app's own; the admin panel tab also holds the server's (the panel's back end). */
const groupApp = (tab: Tab): ErrorApp => (tab === "admin" ? "server" : tab);
const ErrorReports = lazy(() => import("../errors/ErrorReports").then((module) => ({ default: module.ErrorReports })));

/** The demo build's groups: one store per tab, so "Mark fixed" stays until a reload, like the live list would. */
const demoErrors = createDemoErrors();

const appLabel = (app: ErrorApp) => (app === "driver" ? tr("Driver") : app === "rider" ? tr("Rider") : tr("Server"));
const platformLabel = (platform: ErrorPlatform) => (platform === "android" ? tr("Android") : platform === "ios" ? tr("iPhone") : platform === "web" ? tr("Web") : tr("Server"));
const statusLabel = (status: ErrorStatus) => (status === "open" ? tr("Open error") : tr("Fixed error"));

/**
 * Contract v0.16.0 §11 (owner 2026-10-29, "Crashes & errors"): crashes and errors from the driver app, the rider app
 * and the server, grouped by fingerprint, newest first. Every admin role sees it and may mark a group fixed or open
 * again (owner: "No code now every one can see and later we add"). Live: GET /admin/errors every 30 s and
 * PATCH /admin/errors/{id}; the demo build answers the same shapes from example data.
 */
export function ErrorsPage() {
  const live = useLiveSessionMaybe();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<ErrorFilters>({});
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("rider");
  const [traceOf, setTraceOf] = useState<string | null>(null);
  // Page job: "Load more" reads the next page (cursor); the demo has one page.
  const pages = useInfiniteQuery({
    queryKey: ["errors", live ? "live" : "demo", filters],
    queryFn: async ({ pageParam }): Promise<ErrorGroupPage> => (live
      ? live.client.json<ErrorGroupPage>(`${errorsPath({ ...filters, app: undefined })}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`)
      : demoErrors.list({ ...filters, app: undefined })),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? null,
    refetchInterval: ERRORS_REFRESH_MS,
  });
  const list = { ...pages, data: pages.data ? { items: pages.data.pages.flatMap((page) => page.items), nextCursor: pages.data.pages.at(-1)?.nextCursor ?? null } : undefined };
  const mark = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: ErrorStatus }): Promise<ErrorGroup> =>
      live
        ? live.client.json<ErrorGroup>(`/admin/errors/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }), idempotencyKey: crypto.randomUUID() })
        : demoErrors.patch(id, status),
    onMutate: () => setFailed(false),
    onError: () => setFailed(true),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["errors"] }),
  });
  const everyApp = useMemo(() => sortNewest(list.data?.items ?? []), [list.data]);
  const items = useMemo(() => everyApp.filter((item) => item.app === groupApp(tab)), [everyApp, tab]);
  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t, everyApp.filter((item) => item.app === groupApp(t)).length])) as Record<Tab, number>, [everyApp]);
  // The version filter offers every version seen so far, so choosing one keeps the others in the list.
  const [seen, setSeen] = useState<string[]>([]);
  const versions = useMemo(() => versionsOf(items), [items]);
  if (versions.some((version) => !seen.includes(version))) setSeen([...new Set([...seen, ...versions])].sort((a, b) => b.localeCompare(a, "en", { numeric: true })));
  const set = (patch: Partial<ErrorFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "—");

  return (
    <>
    <div className="errors-page">
      <div className="page-heading">
        <div>
          <h2>{tr("Crashes & errors")}</h2>
          <p>{tr("Crashes and errors from the driver app, the rider app and the server, grouped when they are the same. Newest first.")}</p>
        </div>
      </div>
      <div className="errors-tabs" role="tablist" aria-label={tr("App")}>
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} data-command="admin.errors.view" className={`dash-btn ${tab === t ? "" : "ghost"}`} onClick={() => { setTab(t); setOpen(null); setTraceOf(null); }}>
            {tabLabel(t)} <small>({counts[t]})</small>
          </button>
        ))}
      </div>
      <Suspense fallback={null}>
        <TraceSettingsCard app={tab} />
      </Suspense>
      <section className="panel" aria-label={tr("Crashes & errors")} role="tabpanel">
        <div className="pl-filters errors-filters">
          <select aria-label={tr("Platform")} data-command="admin.errors.view" value={filters.platform ?? ""} onChange={(e) => set({ platform: (e.target.value || undefined) as ErrorPlatform | undefined })}>
            <option value="">{tr("Every platform")}</option>
            {ERROR_PLATFORMS.map((platform) => <option key={platform} value={platform}>{platformLabel(platform)}</option>)}
          </select>
          <select aria-label={tr("Version")} data-command="admin.errors.view" value={filters.version ?? ""} onChange={(e) => set({ version: e.target.value || undefined })}>
            <option value="">{tr("Every version")}</option>
            {seen.map((version) => <option key={version} value={version}>{version}</option>)}
          </select>
          <select aria-label={tr("Kind")} data-command="admin.errors.view" value={filters.kind ?? ""} onChange={(e) => set({ kind: (e.target.value || undefined) as ErrorKind | undefined })}>
            <option value="">{tr("Every kind")}</option>
            {ERROR_KINDS.map((kind) => <option key={kind} value={kind}>{tr(kindLabelKey(kind))}</option>)}
          </select>
          <select aria-label={tr("Status")} data-command="admin.errors.view" value={filters.status ?? ""} onChange={(e) => set({ status: (e.target.value || undefined) as ErrorStatus | undefined })}>
            <option value="">{tr("Any status")}</option>
            {ERROR_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
          </select>
          {list.isSuccess ? <small className="dx-calm">{trn("{0} groups", items.length)}</small> : null}
        </div>
        {list.isError ? <p role="alert" className="dx-warn">{tr("Could not load crashes and errors. It is tried again in 30 seconds.")}</p> : null}
        {failed ? <p role="alert" className="dx-warn">{tr("Could not change the status. Try again.")}</p> : null}
        {list.isPending ? <p className="state-line">{tr("Loading.")}</p> : null}
        {list.isSuccess && items.length === 0 ? <p className="dx-calm errors-empty">{tr("No crashes or errors here.")}</p> : null}
        {(() => { const more = moreNote(list.data); return more ? <p className="dx-calm" role="status" data-testid="list-more-note">{trx(more.text, more.args)}</p> : null; })()}
        <LoadMore hasMore={Boolean(pages.hasNextPage)} loading={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()} />
        {items.length ? (
          <DataTable
            head={[tr("App"), tr("Platform"), tr("Version"), tr("Message"), tr("Count"), tr("Devices"), tr("First seen"), tr("Last seen"), tr("Status"), tr("Action")]}
            rowIds={items.map((item) => item.id)}
            rows={items.map((item) => [
              appLabel(item.app),
              platformLabel(item.platform),
              item.appVersions.join(", "),
              {
                text: item.message,
                node: (
                  <span className="errors-message">
                    <span className={`errors-kind ${item.kind}`}>{tr(kindLabelKey(item.kind))}</span> <strong>{item.message}</strong>
                    {item.topFrame ? <code>{item.topFrame}</code> : null}
                  </span>
                ),
              },
              String(item.count),
              String(item.devices),
              when(item.firstSeen),
              when(item.lastSeen),
              { text: statusLabel(item.status), node: <span className={`errors-pill ${item.status}`}>{statusLabel(item.status)}</span> },
              {
                text: "",
                node: (
                  <span className="errors-actions">
                  <button
                    type="button"
                    data-command="admin.errors.view"
                    className="dash-btn small ghost"
                    aria-expanded={open === item.id}
                    onClick={() => setOpen(open === item.id ? null : item.id)}
                  >
                    {open === item.id ? tr("Hide details") : tr("Details")}
                  </button>
                  <button
                    type="button"
                    data-command="admin.errors.view"
                    className="dash-btn small ghost"
                    aria-pressed={traceOf === item.id}
                    onClick={() => setTraceOf(traceOf === item.id ? null : item.id)}
                  >
                    {tr("Bug log")}
                  </button>
                  <button
                    type="button"
                    data-command="admin.errors.status"
                    className="dash-btn small ghost"
                    disabled={mark.isPending}
                    onClick={() => mark.mutate({ id: item.id, status: item.status === "open" ? "fixed" : "open" })}
                  >
                    {item.status === "open" ? tr("Mark fixed") : tr("Reopen")}
                  </button>
                  </span>
                ),
              },
            ])}
          />
        ) : null}
        {open && items.some((item) => item.id === open) ? (
          <Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}>
            <ErrorReports group={items.find((item) => item.id === open)!} />
          </Suspense>
        ) : null}
        <p className="dx-calm errors-note">{tr("A group marked fixed opens again by itself if it happens again. Personal data (e-mails, phone numbers, places) is removed before a report is saved; reports are kept 30 days.")}</p>
      </section>
    </div>
    <Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}>
      {tab === "admin" ? <BugTraces key="admin-crashes" app="admin" mode="crashes" /> : null}
      {traceOf ? <BugTraces key={`of-${traceOf}`} app={tab} mode="crash" errorId={traceOf} /> : null}
      <BugTraces key={`${tab}-other`} app={tab} mode="other" />
      <SentryIssues key={`${tab}-sentry`} app={tab} />
    </Suspense>
    </>
  );
}
