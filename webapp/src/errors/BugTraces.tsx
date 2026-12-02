import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr, trn } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { DataTable } from "../ui/DataTable";
import { TracePersonSwitch } from "./TracePersonSwitch";
import { demoTraces } from "./demoTraces";
import {
  fieldsText,
  isAlarm,
  offsetText,
  settingProblem,
  timeline,
  TRACE_AREAS,
  TRACE_REASONS,
  TRACE_SETTINGS_PATH,
  tracePath,
  tracesPath,
  type Trace,
  type TraceApp,
  type TraceArea,
  type TraceFilters,
  type TracePage,
  type TraceReason,
  type TraceSettings,
} from "./traces";

/**
 * Contract v0.18.193 (contract.json#diagnosticTrace; owner 2026-11-29 "I want bug log for each functionality of both apps"):
 * Crashes & errors › Bug traces. The global switch and the settings (keep days, every N minutes, default hours), the
 * trace list (filter by app, reason and person id) and the timeline of one trace (time, +ms, area, event, fields; filter by
 * area). Live: GET /admin/traces every 30 s, GET /admin/traces/{id}, GET/PUT /admin/traces/settings; the demo build answers
 * the same shapes from example data.
 */
export { demoTraces };

const appLabel = (app: TraceApp) => (app === "driver" ? tr("Driver app") : app === "rider" ? tr("Rider app") : tr("Admin panel"));
const reasonLabel = (reason: TraceReason) => (reason === "error" ? tr("Error") : reason === "suspicious" ? tr("Suspicious") : tr("Admin switch"));
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" });

/** The master switch, this tab's own switch and the settings (keep days, every N minutes, default hours). */
export function TraceSettingsCard({ app }: { app: TraceApp }) {
  const live = useLiveSessionMaybe();
  const [person, setPerson] = useState("");
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);
  const settings = useQuery({
    queryKey: ["traceSettings", live ? "live" : "demo"],
    queryFn: async (): Promise<TraceSettings> => (live ? live.client.json<TraceSettings>(TRACE_SETTINGS_PATH) : demoTraces.settings()),
  });
  const save = useMutation({
    mutationFn: async (patch: Partial<Omit<TraceSettings, "apps">> & { apps?: Partial<TraceSettings["apps"]> }): Promise<TraceSettings> =>
      live
        ? live.client.json<TraceSettings>(TRACE_SETTINGS_PATH, { method: "PUT", body: JSON.stringify(patch), idempotencyKey: crypto.randomUUID() })
        : demoTraces.putSettings(patch),
    onMutate: () => setFailed(false),
    onError: () => setFailed(true),
    onSuccess: (next) => queryClient.setQueryData(["traceSettings", live ? "live" : "demo"], next),
  });
  const value = settings.data;
  const number = (key: "keepDays" | "everyMinutes" | "defaultHours", label: string) => (
    <label className="bt-setting">
      <span>{label}</span>
      <input
        type="number"
        data-command="admin.traces.settings"
        aria-label={label}
        defaultValue={value?.[key]}
        key={`${key}-${value?.[key]}`}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (!settingProblem(key, n) && n !== value?.[key]) save.mutate({ [key]: n });
        }}
      />
    </label>
  );
  if (!value) return null;
  const appOn = value.apps?.[app] ?? true;
  return (
    <div className="bt-settings panel" data-testid="trace-settings">
      <label className="bt-switch">
        <input type="checkbox" role="switch" data-command="admin.traces.settings" checked={value.enabled} disabled={save.isPending} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
        <strong>{tr("Bug traces on")}</strong>
      </label>
      <label className="bt-switch">
        <input type="checkbox" role="switch" data-command="admin.traces.settings" aria-label={`${tr("Bug log")}: ${appLabel(app)}`} checked={appOn} disabled={save.isPending || !value.enabled} onChange={(e) => save.mutate({ apps: { [app]: e.target.checked } })} />
        <strong>{tr("Bug log")}: {appLabel(app)}</strong>
      </label>
      {!value.enabled ? <small className="dx-warn">{tr("Off: the apps send no bug trace at all.")}</small> : null}
      {number("keepDays", tr("Keep traces (days)"))}
      {number("everyMinutes", tr("Send every N minutes"))}
      {number("defaultHours", tr("On for (hours)"))}
      <small className="dx-calm">{tr("Traces are kept at most 30 days.")}</small>
      <label className="bt-setting">
        <span>{tr("Trace this person")}</span>
        <input aria-label={`${tr("Trace this person")}: ${tr("Person id")}`} placeholder={tr("Person id")} data-command="admin.traces.switch" value={person} onChange={(e) => setPerson(e.target.value.trim())} />
      </label>
      {/^[A-Za-z0-9_-]{1,64}$/.test(person) ? <TracePersonSwitch key={`${app}-${person}`} actor={app} subjectId={person} /> : null}
      {failed ? <p role="alert" className="dx-warn">{tr("Could not save. Try again.")}</p> : null}
    </div>
  );
}

/** One trace's timeline, filterable by area; error and suspicious events are marked. */
export function TraceTimeline({ trace }: { trace: Trace }) {
  const [areas, setAreas] = useState<Set<TraceArea>>(new Set());
  const events = timeline(trace.events, areas);
  const first = trace.events.reduce((min, e) => Math.min(min, e.m), Number.POSITIVE_INFINITY);
  const toggle = (area: TraceArea) =>
    setAreas((current) => {
      const next = new Set(current);
      if (next.has(area)) next.delete(area);
      else next.add(area);
      return next;
    });
  return (
    <section className="bt-timeline" aria-label={tr("Timeline")} data-testid="trace-timeline">
      <div className="bt-areas" role="group" aria-label={tr("Area")}>
        <button type="button" className={`dash-btn small ${areas.size === 0 ? "" : "ghost"}`} data-command="admin.errors.view" onClick={() => setAreas(new Set())}>
          {tr("Every area")}
        </button>
        {TRACE_AREAS.map((area) => (
          <button key={area} type="button" aria-pressed={areas.has(area)} className={`dash-btn small ${areas.has(area) ? "" : "ghost"}`} data-command="admin.errors.view" onClick={() => toggle(area)}>
            {area}
          </button>
        ))}
      </div>
      <ol className="bt-events">
        {events.map((e, i) => (
          <li key={`${e.m}-${i}`} className={isAlarm(e) ? "bt-alarm" : undefined}>
            <time>{when(e.t)}</time>
            <span className="bt-offset">{offsetText(first, e.m)}</span>
            <span className={`bt-area a-${e.a}`}>{e.a}</span>
            <strong>{e.n}</strong>
            <code>{fieldsText(e.f)}</code>
          </li>
        ))}
      </ol>
    </section>
  );
}

function OpenTrace({ id }: { id: string }) {
  const live = useLiveSessionMaybe();
  const one = useQuery({
    queryKey: ["trace", live ? "live" : "demo", id],
    queryFn: async (): Promise<Trace> => (live ? live.client.json<Trace>(tracePath(id)) : demoTraces.get(id)),
  });
  if (one.isPending) return <p className="state-line">{tr("Loading.")}</p>;
  if (!one.data) return null;
  return <TraceTimeline trace={one.data} />;
}

/**
 * One list of a tab: mode "other" = the traces that are not crashes (suspicious, admin switch; for the admin panel its
 * failed actions and errors too), "crashes" = the admin panel's own crash and error traces, "crash" = the bug log of one
 * crash group (errorId: the events before it).
 */
export function BugTraces({ app, mode, errorId }: { app: TraceApp; mode: "other" | "crashes" | "crash"; errorId?: string }) {
  const live = useLiveSessionMaybe();
  const [filters, setFilters] = useState<TraceFilters>({});
  const [open, setOpen] = useState<string | null>(null);
  const query: TraceFilters =
    mode === "crash" ? { app, errorId } : mode === "crashes" ? { ...filters, app, reason: "error" } : app === "admin" ? { ...filters, app, reason: filters.reason ?? "switch" } : { ...filters, app, other: true };
  const list = useQuery({
    queryKey: ["traces", live ? "live" : "demo", query],
    queryFn: async (): Promise<TracePage> => (live ? live.client.json<TracePage>(tracesPath(query)) : demoTraces.list(query)),
    refetchInterval: 30_000,
  });
  const items = list.data?.items ?? [];
  const set = (patch: Partial<TraceFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const title = mode === "crash" ? tr("Bug log") : mode === "crashes" ? `${tr("Crashes & errors")}: ${appLabel(app)}` : `${tr("Bug traces")}: ${appLabel(app)}`;
  // A single linked trace opens at once.
  const shown = open ?? (mode === "crash" && items.length === 1 ? items[0]!.traceId : null);
  return (
    <section className="panel bug-traces" aria-label={title} data-testid={`bug-traces-${mode}`}>
      <h3>{title}</h3>
      {mode === "other" ? (
        <p className="dx-calm">
          {tr(
            "The last events of the driver and rider apps (screens, buttons, online and radar, sounds, pushes, the ride steps, network calls), sent on an error, on something suspicious or while tracing is on for a person. No names, phone numbers, e-mails, free text or places.",
          )}
        </p>
      ) : null}
      {mode !== "crash" ? (
        <div className="pl-filters errors-filters">
          {mode === "other" && app !== "admin" ? (
            <select aria-label={`${tr("Bug traces")}: ${tr("Reason")}`} data-command="admin.errors.view" value={filters.reason ?? ""} onChange={(e) => set({ reason: (e.target.value || undefined) as TraceReason | undefined })}>
              <option value="">{tr("Every reason")}</option>
              {TRACE_REASONS.filter((r) => r !== "error").map((reason) => <option key={reason} value={reason}>{reasonLabel(reason)}</option>)}
            </select>
          ) : null}
          <input aria-label={`${title}: ${tr("Person id")}`} placeholder={tr("Person id")} data-command="admin.errors.view" value={filters.subjectId ?? ""} onChange={(e) => set({ subjectId: e.target.value || undefined })} />
          {list.isSuccess ? <small className="dx-calm">{trn("{0} traces", items.length)}</small> : null}
        </div>
      ) : null}
      {list.isError ? <p role="alert" className="dx-warn">{tr("Could not load the bug traces. It is tried again in 30 seconds.")}</p> : null}
      {list.isSuccess && items.length === 0 ? <p className="dx-calm">{tr("No bug traces here.")}</p> : null}
      {items.length ? (
        <DataTable
          head={[tr("Received"), tr("Person"), tr("Reason"), tr("Events"), tr("Version"), tr("Action")]}
          rowIds={items.map((item) => item.traceId)}
          rows={items.map((item) => [
            when(item.receivedAt),
            { text: item.subjectId, node: <span title={item.person}><code>{item.subjectId}</code></span> },
            { text: reasonLabel(item.reason), node: <span className={`errors-kind ${item.reason}`}>{reasonLabel(item.reason)}{item.detail ? ` · ${item.detail}` : ""}</span> },
            String(item.eventCount),
            [item.platform, item.appVersion].filter(Boolean).join(" "),
            {
              text: "",
              node: (
                <button type="button" data-command="admin.errors.view" className="dash-btn small ghost" aria-expanded={shown === item.traceId} onClick={() => setOpen(shown === item.traceId ? "" : item.traceId)}>
                  {shown === item.traceId ? tr("Hide details") : tr("Details")}
                </button>
              ),
            },
          ])}
        />
      ) : null}
      {shown && items.some((item) => item.traceId === shown) ? <OpenTrace id={shown} /> : null}
    </section>
  );
}
