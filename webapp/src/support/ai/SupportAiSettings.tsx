import { useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../../i18n";
import { ApiError } from "../../api/httpClient";
import { useLiveSession } from "../../live/LiveSessionContext";
import { adminLabel } from "../../live/format";
import { DateText, ErrorLine } from "../../live/ui";
import type { SupportSettings } from "../../live/types";
import { AI_NAME } from "../chatDock/ticketState";
import { AI_LIMITS, aiIssue, aiRefusal, draftOf, missingText, saveBody, type AiDraft, type AiTester, type SupportAiSettings as Settings } from "./aiSettings";
import "../autoMessages/autoMessages.css";

const PATH = "/admin/support/ai";
const KEY = ["live", "supportAi"];
const COUNTRIES = [["SE", "Sweden"], ["FR", "France"], ["TN", "Tunisia"]] as const;

/**
 * Admin › Support › Settings: the AI in the support chat (contract v0.18.323, contract.json#supportDesk.aiFirst). Only a
 * Super admin sees it. It has its own address and version, so a save of the other support settings cannot change it.
 * PROPOSAL (waits for the owner): the place under the other two boxes, the look (their own) and the new sentences.
 */
export function SupportAiSettings({ country }: { country: "SE" | "FR" | "TN" }) {
  const { admin } = useLiveSession();
  return admin?.role === "super" ? <Panel country={country} /> : null;
}

function Panel({ country }: { country: "SE" | "FR" | "TN" }) {
  const { client } = useLiveSession();
  const queryClient = useQueryClient();
  const read = useQuery({ queryKey: KEY, queryFn: () => client.json<Settings>(PATH), retry: (count, failure) => !(failure instanceof ApiError && failure.status === 404) && count < 1 });
  const [draft, setDraft] = useState<AiDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const saved = read.data;
  const title = <h3>{AI_NAME}</h3>;
  if (!saved) return (
    <section className="panel" data-testid="support-ai-settings">
      {title}
      {read.isLoading ? <p className="state-line">{tr("Loading.")}</p> : read.error instanceof ApiError && read.error.status === 404 ? <p className="dx-calm">{tr("Not available yet")}</p> : <ErrorLine error={read.error} onRetry={() => void read.refetch()} />}
    </section>
  );
  const now = draft ?? draftOf(saved);
  const issue = aiIssue(now, saved.limits);
  const missing = missingText(saved.missing);
  const change = (next: Partial<AiDraft>) => { setNotice(""); setDraft({ ...now, ...next }); };

  async function save() {
    if (busy || issue) return;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      queryClient.setQueryData(KEY, await client.put<Settings>(PATH, saveBody(now, saved?.limits)));
      setDraft(null);
      setNotice(tr("Saved."));
    } catch (failure) {
      setError(aiRefusal(failure));
    } finally {
      setBusy(false);
    }
  }
  const undo = () => { setDraft(null); setError(null); setNotice(""); void read.refetch(); };

  return (
    <section className="panel am-panel" data-testid="support-ai-settings">
      {title}
      <p className="op-help">{tr("Answers first in the support chat, for riders and drivers. A colleague takes over when it cannot help.")}</p>
      {missing ? <p className="dx-readonly" data-testid="support-ai-missing">{missing}</p> : null}
      <fieldset className="sp-fieldset" disabled={busy}>
        <div className="op-inline wrap" role="group" aria-label={tr("Countries")}>
          {COUNTRIES.map(([code, name]) => (
            <label key={code} className="op-inline"><input className="am-switch" type="checkbox" role="switch" aria-label={tr("{0} on", [tr(name)])} checked={now.countries[code]} onChange={(event) => change({ countries: { ...now.countries, [code]: event.target.checked } })} />{tr(name)}</label>
          ))}
        </div>
        <label className="field"><span>{tr("AI model")}</span>
          <select value={now.model} onChange={(event) => change({ model: event.target.value })}>
            <option value="">{tr("Choose")}</option>
            {[...new Set([...saved.models, ...(now.model ? [now.model] : [])])].map((model) => <option key={model} value={model}>{model}</option>)}
          </select>
        </label>
        <h4>{tr("Limits")}</h4>
        <div className="ai-limits">
          {AI_LIMITS.map(({ key, label, whole }) => (
            <label key={key} className="field"><span>{tr(label)}</span>
              <input type="text" inputMode={whole ? "numeric" : "decimal"} maxLength={8} value={now.limits[key]} onChange={(event) => change({ limits: { ...now.limits, [key]: event.target.value } })} />
            </label>
          ))}
        </div>
      </fieldset>
      {issue ? <p className="error-line" role="alert">{issue}</p> : null}
      {error ? <ErrorLine error={error} /> : null}
      {notice ? <p className="dx-calm" role="status">{notice}</p> : null}
      <div className="op-inline">
        <button type="button" className="secondary-btn" data-command="admin.ticket.view" disabled={!draft || busy} onClick={undo}>{tr("Undo changes")}</button>
        <button type="button" className="primary-btn" data-command="admin.ticket.settings" disabled={!draft || busy || Boolean(issue)} onClick={() => void save()}>{tr("Save settings")}</button>
      </div>
      <Testers testers={saved.testers} country={country} />
    </section>
  );
}

/** Riders and drivers the AI answers also while their country is off. Each change is saved at once, apart from the form above. */
function Testers({ testers, country }: { testers: AiTester[]; country: "SE" | "FR" | "TN" }) {
  const { client, admin } = useLiveSession();
  const queryClient = useQueryClient();
  const [person, setPerson] = useState<AiTester["person"]>("rider");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Who added: the server gives an id; the names this page already has are put to it.
  const staff = queryClient.getQueryData<SupportSettings>(["live", "supportSettings", country])?.agents ?? [];
  const nameOf = (id: string) => (id === admin?.adminId ? adminLabel(admin.firstName) : (staff.find((one) => one.adminId === id)?.name ?? id));
  async function send(path: string, body: Pick<AiTester, "person" | "personId">, done?: () => void) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await client.post(`${PATH}/testers${path}`, body) as Settings;
      // Only the list: a version somebody else saved meanwhile must still stop the form above.
      queryClient.setQueryData<Settings>(KEY, (old) => (old ? { ...old, testers: next.testers } : next));
      done?.();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  const personId = typed.trim();
  return (
    <div className="sp-fieldset" data-testid="support-ai-testers">
      <h4>{tr("Test list")}</h4>
      <p className="op-help">{tr("The AI answers these people also while their country is off. Saved at once.")}</p>
      {testers.length ? (
        <ul className="pm-list">
          {testers.map((one) => (
            <li key={`${one.person}:${one.personId}`} className="op-inline wrap">
              <span>{one.person === "rider" ? tr("Rider") : tr("Driver")} · <Link to={`/${one.person === "rider" ? "riders" : "drivers"}/${encodeURIComponent(one.personId)}`}>{one.personId}</Link></span>
              <small className="op-help">{tr("By {0}", [nameOf(one.addedBy)])} · <DateText value={one.addedAt} withTime /></small>
              <button type="button" className="dash-btn small ghost" data-command="admin.ticket.settings" disabled={busy} onClick={() => void send("/remove", { person: one.person, personId: one.personId })}>{tr("Remove {0}", [one.personId])}</button>
            </li>
          ))}
        </ul>
      ) : <p className="dx-calm">{tr("Nobody")}</p>}
      <form className="op-inline wrap" onSubmit={(event) => { event.preventDefault(); if (personId) void send("", { person, personId }, () => setTyped("")); }}>
        <select aria-label={`${tr("Rider")} / ${tr("Driver")}`} value={person} onChange={(event) => setPerson(event.target.value as AiTester["person"])}>
          <option value="rider">{tr("Rider")}</option>
          <option value="driver">{tr("Driver")}</option>
        </select>
        <input aria-label={person === "rider" ? tr("Rider id") : tr("Driver id")} placeholder={person === "rider" ? tr("Rider id") : tr("Driver id")} maxLength={80} value={typed} onChange={(event) => setTyped(event.target.value)} />
        <button type="submit" className="dash-btn small" data-command="admin.ticket.settings" disabled={busy || !personId}>{tr("Add")}</button>
      </form>
      {error ? <ErrorLine error={error} /> : null}
    </div>
  );
}
