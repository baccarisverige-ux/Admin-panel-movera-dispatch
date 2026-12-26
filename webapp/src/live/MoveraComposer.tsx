import { useState } from "react";
import { tr } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { ErrorLine } from "./ui";
import { BROADCAST_PERMISSION, allConfirmed, countCall, recipientModes, moveraCall, parseDriverIds, recipientCount, sendIssue, type Recipients } from "./moveraMessages";
import { sendMovera } from "./moveraSend";

/**
 * v0.18.202 job 4 step 3 (contract.json#driverNoticeGroups.moveraSend; Fable 2026-12-05): Admin › Support "New message"
 * from Movera to one rider, or to one driver, several or all; a confirm step names how many get it, and All needs the count typed.
 */
export function MoveraComposer({ onSent }: { onSent: (text: string) => void }) {
  const { client, admin } = useLiveSession();
  const modes = recipientModes(Boolean(admin?.permissions?.includes(BROADCAST_PERMISSION) || admin?.role === "super"));
  const [mode, setMode] = useState<Recipients>("one");
  const [idsText, setIdsText] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // All drivers: the count shown in the confirm step (the drivers list total; the server skips blocked and deleted ones).
  const { ids, bad } = parseDriverIds(mode === "all" ? "" : idsText);
  // Fix 2 (Fable 2026-12-05): the server's own count (a dry run of the same send), read when Next is pressed.
  const [serverCount, setServerCount] = useState<number | null>(null);
  const count = serverCount ?? recipientCount(mode, ids, 0);
  const issue = bad.length ? tr("Not valid ids: {0}", [bad.join(", ")]) : (() => { const i = sendIssue(mode, ids, title, body); return i ? tr(i as Parameters<typeof tr>[0]) : null; })();

  async function next() {
    const call = countCall(mode, ids, title.trim(), body.trim());
    setError(null);
    if (!call) { setServerCount(null); setConfirming(true); return; }
    setBusy(true);
    try {
      const answer = await client.post(call.path, call.body) as { queued?: number } | undefined;
      setServerCount(answer?.queued ?? 0);
      setConfirming(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const call = moveraCall(mode, ids, title.trim(), body.trim());
      const answer = await (mode === "rider" ? client.post<{ queued?: number } | undefined>(call.path, call.body) : sendMovera<{ queued?: number } | undefined>(client, call));
      onSent(mode === "rider" ? tr("Sent. The rider gets it in the app.") : tr("Sent. {0} drivers will get it.", [String(answer?.queued ?? count)]));
      setConfirming(false); setTyped(""); setTitle(""); setBody(""); setIdsText("");
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label={tr("Message from Movera")} data-testid="movera-composer">
      <h3>{tr("Message from Movera")}</h3>
      <label className="field">{tr("Send to")}
        <select aria-label={tr("Send to")} value={mode} onChange={(event) => { setMode(event.target.value as Recipients); setConfirming(false); setTyped(""); setServerCount(null); }}>
          <option value="rider">{tr("One rider")}</option>
          {/* Owner 2026-12-05: Several / All only with drivers.broadcast. */}
          {modes.includes("one") ? <option value="one">{tr("One driver")}</option> : null}
          {modes.includes("several") ? <option value="several">{tr("Several drivers")}</option> : null}
          {modes.includes("all") ? <option value="all">{tr("All drivers")}</option> : null}
        </select>
      </label>
      {mode !== "all" ? <label className="field">{mode === "rider" ? tr("Rider id") : tr("Driver ids")}<textarea aria-label={mode === "rider" ? tr("Rider id") : tr("Driver ids")} rows={mode === "several" ? 3 : 1} value={idsText} onChange={(event) => setIdsText(event.target.value)} /></label> : null}
      {mode !== "rider" ? <label className="field">{tr("Title")}<input aria-label={tr("Title")} maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} /></label> : null}
      <label className="field">{tr("Message")}<textarea aria-label={tr("Message")} rows={4} maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} /></label>
      {issue ? <p className="op-help">{issue}</p> : null}
      {!confirming ? (
        <button type="button" className="primary-btn" data-command="admin.ticket.view" disabled={Boolean(issue)} onClick={() => void next()}>{tr("Next")}</button>
      ) : (
        <div className="op-inline wrap" data-testid="movera-confirm">
          <p><b>{mode === "rider" ? tr("One rider gets this message.") : tr("{0} drivers get this message.", [String(count)])}</b></p>
          {mode === "all" ? <label className="field">{tr("Type {0} to send to all drivers.", [String(count)])}<input aria-label={tr("Number of drivers")} inputMode="numeric" value={typed} onChange={(event) => setTyped(event.target.value)} /></label> : null}
          <button type="button" className="primary-btn" data-command="admin.support.reply" disabled={busy || Boolean(issue) || !allConfirmed(mode, typed, count) || (mode === "all" && count === 0)} onClick={() => void send()}>{tr("Send")}</button>
          <button type="button" className="secondary-btn" data-command="admin.ticket.view" disabled={busy} onClick={() => { setConfirming(false); setTyped(""); setServerCount(null); }}>{tr("Cancel")}</button>
        </div>
      )}
      {error ? <ErrorLine error={error} /> : null}
    </section>
  );
}
