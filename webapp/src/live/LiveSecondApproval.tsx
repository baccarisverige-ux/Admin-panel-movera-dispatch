import { useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UsersRound } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { errorText, liveMoney, shortDateTime } from "./format";
import { ACTION_LABEL, approvalErrorText, clearSecondFactorAsk, onSecondFactorAsk, secondFactorAsked, decide, decidedText, decisionNoteText, loadApprovals, loadApprovalSetting, minorDigitsOf, pendingOf, saveApprovalSetting, toMajor, type ApprovalItem } from "./secondApproval";
import { loadTotpState } from "./twoFactor";
import { saidOf, useSaid, type Said } from "./keptSentence";
import { ErrorLine, isVersionMismatch } from "./ui";
import { refundReasonLabel } from "./refundReasons";

/**
 * v0.18.226 (contract.json#adminApproval): Payments › Rules — the second approver for refunds (setting: super admin,
 * reason + own two-step code; everyone sees it) and the approvals queue (Approve / Reject with a note; the requester
 * sees his own, also rejected and expired ones, with the reason). Every value is the server's.
 */
const CURRENCIES = ["SEK", "EUR", "TND"] as const;
const errText = (error: unknown) => approvalErrorText(error) ?? errorText(error);

export function LiveSecondApproval() {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const isSuper = session?.admin?.role === "super";
  const read = useQuery({ queryKey: ["live", "second-approval"], enabled: Boolean(session), queryFn: () => loadApprovalSetting(session!.client) });
  const [draft, setDraft] = useState<{ on: boolean; max: Record<string, string> } | null>(null);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  if (!session) return null;
  if (read.error) return <ErrorLine error={read.error} onRetry={() => void read.refetch()} />; // never a silent empty card
  if (!read.data) return <p className="state-line">{tr("Loading.")}</p>;
  const s = read.data;
  const current = draft ?? { on: s.on, max: Object.fromEntries(CURRENCIES.map((c) => [c, s.maxMinor[c] ? toMajor(s.maxMinor[c]!, c) : ""])) };
  const save = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      await saveApprovalSetting(session.client, current.on, current.max, reason, code, minorDigitsOf);
      setNotice(tr("Saved."));
      setDraft(null);
      setReason("");
      setCode("");
    } catch (error) {
      setNotice(errText(error));
    } finally {
      await queries.invalidateQueries({ queryKey: ["live", "second-approval"] });
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <section className="fd-box" data-testid="second-approval-setting">
        <h3><UsersRound size={15} aria-hidden="true" /> {tr("Second approver for money actions")}</h3>
        <p className="dx-calm" data-testid="second-approval-info">{tr("A second admin must approve admin refunds and the other money actions (wallet credit, payouts by hand, the weekly payout run, payout adjustments, driver pay changes, driver bonuses, no-show reversals) over the maximum. Default ON; 2 000 kr, 180 EUR and 600 TND; a currency without a maximum always needs the second approver. Amounts add up: per trip for driver pay and bonuses, over 24 hours per rider or driver for wallet credits, payouts by hand and adjustments; a weekly run counts once. Only a super admin changes it, with a reason and their two-step code; every change is in the audit.")}</p>
        <p data-testid="second-approval-state">
          {s.on ? tr("ON") : tr("OFF")}
          {" · "}
          {CURRENCIES.map((c) => (s.maxMinor[c] ? liveMoney({ amountMinor: s.maxMinor[c]!, currency: c }) : `${c}: ${tr("no maximum (always held)")}`)).join(" · ")}
        </p>
        {isSuper ? (
          <>
            <label className="field-inline"><input type="checkbox" checked={current.on} onChange={(e) => setDraft({ ...current, on: e.target.checked })} /> {tr("Second approver on")}</label>
            {CURRENCIES.map((c) => (
              <label className="field" key={c}><span>{tr("Maximum in {0}", [c])}</span><input aria-label={tr("Maximum in {0}", [c])} inputMode="decimal" value={current.max[c] ?? ""} onChange={(e) => setDraft({ ...current, max: { ...current.max, [c]: e.target.value } })} /></label>
            ))}
            <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <label className="field"><span>{tr("Your 6-digit code or a recovery code")}</span><input aria-label={tr("Your 6-digit code")} autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} /></label>
            <button type="button" className="dash-btn small" data-command="admin.server.secondApprovalSave" disabled={busy || reason.trim().length < 3 || code.trim().length < 6} onClick={() => void save()}>{tr("Save")}</button>
          </>
        ) : null}
        {notice ? <p role="status">{notice}</p> : null}
      </section>
      <LiveApprovalsQueue />
    </>
  );
}

/** What a request would pay. Several amounts come as `run` and are all said; one of them alone would mislead. */
function ApprovalAmount({ item }: { item: ApprovalItem }) {
  if (!item.run?.total.length) return item.amount ? liveMoney(item.amount) : "—";
  return <span data-testid="approval-run">{tr("{0} payouts", [item.run.count])}: {item.run.total.map(liveMoney).join(" + ")}</span>;
}

function ApprovalRow({ item, mine, onDone }: { item: ApprovalItem; mine: boolean; onDone: (text: Said) => void }) {
  const session = useLiveSessionMaybe();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!session) return null;
  const run = async (decision: "approve" | "reject") => {
    setBusy(true);
    try {
      onDone(tr(decidedText(await decide(session.client, item.approvalId, decision, note))));
    } catch (error) {
      onDone(saidOf(error, errText));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="op-inline wrap" data-testid="approval-row">
      <span>
        {trx(ACTION_LABEL[item.action] ?? item.action)} · <ApprovalAmount item={item} /> · {item.targetId} · {shortDateTime(item.requestedAt, uiLocale())}
        {item.reasonCode ? <> · <b data-testid="approval-reason">{refundReasonLabel(item.reasonCode)}</b></> : null}
        {item.decisionNote ? <> · {tr("Reason")}: {decisionNoteText(item.decisionNote)}</> : null}
      </span>
      {item.status === "pending_approval" && !mine ? (
        <>
          <input aria-label={tr("Note")} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="dash-btn small" data-command="admin.server.approvalApprove" disabled={busy} onClick={() => void run("approve")}>{tr("Approve")}</button>
          <button type="button" className="dash-btn small ghost" data-command="admin.server.approvalReject" disabled={busy} onClick={() => void run("reject")}>{tr("Reject")}</button>
        </>
      ) : item.status === "pending_approval" ? (
        <span className="dx-calm">{tr("Waiting for a second admin")}</span>
      ) : null}
    </li>
  );
}

/** The queue: pending (approve / reject) and the decided ones (the requester sees why). */
export function LiveApprovalsQueue() {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const [said, setNotice] = useState<Said>("");
  const notice = useSaid(said);
  const can = session?.can("approval.decide") ?? false;
  const lists = useQuery({
    queryKey: ["live", "approvals-queue"],
    enabled: Boolean(session) && can,
    queryFn: async () => ({ pending: await loadApprovals(session!.client, "pending_approval"), rejected: await loadApprovals(session!.client, "rejected"), expired: await loadApprovals(session!.client, "expired") }),
  });
  if (!session || !can || !lists.data) return null;
  const me = session.admin?.adminId ?? "";
  const done = (text: Said) => {
    setNotice(text);
    void queries.invalidateQueries({ queryKey: ["live", "approvals-queue"] });
  };
  const money = (items: ApprovalItem[]) => items.filter((i) => i.amount !== undefined);
  return (
    <section className="fd-box" data-testid="approvals-queue">
      <h3>{tr("Waiting for a second admin")}</h3>
      {money(lists.data.pending).length === 0 ? <p className="dx-calm">{tr("Nothing waits.")}</p> : null}
      <ul className="pm-list">{money(lists.data.pending).map((item) => <ApprovalRow key={item.approvalId} item={item} mine={item.requestedBy === me} onDone={done} />)}</ul>
      {money([...lists.data.rejected, ...lists.data.expired]).filter((i) => i.requestedBy === me).length > 0 ? (
        <>
          <h4>{tr("My requests that were not approved")}</h4>
          <ul className="pm-list">{money([...lists.data.rejected, ...lists.data.expired]).filter((i) => i.requestedBy === me).map((item) => (
            <li key={item.approvalId} data-testid="approval-mine-closed">{trx(ACTION_LABEL[item.action] ?? item.action)} · <ApprovalAmount item={item} /> · {item.status === "expired" ? tr("Expired") : tr("Rejected")}{item.decisionNote ? <> · {decisionNoteText(item.decisionNote)}</> : null}</li>
          ))}</ul>
        </>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}

/**
 * v0.18.226 adminApproval.selfApproval: next to a refund button — the ONLY admin approves an amount over the limit with
 * his own fresh code; `send(secondFactor)` repeats the same refund once with it. Shown only while the switch is ON and
 * the admin has two-step sign-in (the server still decides: with another approver the request waits).
 */
export function SelfApproveCode({ send, doneText, onChanged, disabled = false, withReason = false }: { send: (secondFactor: { totpCode: string } | { recoveryCode: string }, reason: string) => Promise<unknown>; doneText: string | ((answer: unknown) => string); /** The record was changed meanwhile: the screen takes the newest one for the next press. */ onChanged?: () => void | Promise<unknown>; disabled?: boolean; /** Part B: screens whose reason is asked in a dialog get their own reason field here. */ withReason?: boolean }) {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const setting = useQuery({ queryKey: ["live", "second-approval"], enabled: Boolean(session), queryFn: () => loadApprovalSetting(session!.client) });
  const mine = useQuery({ queryKey: ["live", "totp-state"], enabled: Boolean(session), queryFn: () => loadTotpState(session!.client) });
  const [code, setCode] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setNotice] = useState<Said>("");
  const notice = useSaid(said);
  // Fable condition (Part B): hidden until the server asked for the code (403 second_factor_required).
  const asked = useSyncExternalStore(onSecondFactorAsk, () => secondFactorAsked());
  if (!session || setting.data?.on !== true || mine.data?.enrolled !== true) return null;
  if ((!asked || disabled) && !notice) return null; // only on the action the admin filled in
  const go = async () => {
    const raw = code.trim();
    const proof = /^[0-9]{6}$/.test(raw) ? { totpCode: raw } : raw.replace(/[^A-Za-z0-9]/g, "").length === 10 ? { recoveryCode: raw } : null;
    if (!proof || busy || (withReason && why.trim().length < 3)) return;
    setBusy(true);
    try {
      const answer = await send(proof, why.trim());
      setNotice(pendingOf(answer) ? tr("Over the limit: waiting for a second admin.") : typeof doneText === "function" ? doneText(answer) : doneText);
      void queries.invalidateQueries({ queryKey: ["live"] }); // the trip / list shows the new money (and version)
      void queries.invalidateQueries({ queryKey: ["records"] });
      setCode("");
      clearSecondFactorAsk();
    } catch (error) {
      // Refused because the record changed: read again before the words say so and before the next press.
      if (isVersionMismatch(error)) {
        await Promise.all([queries.invalidateQueries({ queryKey: ["live", "trip"] }), queries.invalidateQueries({ queryKey: ["records"] })]);
        await onChanged?.();
      }
      setNotice(saidOf(error, errText));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span data-testid="self-approve">
      {asked && !disabled ? (
        <>
          {withReason ? <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} /></label> : null}
          <label className="field"><span>{tr("Your two-step code (only admin)")}</span><input aria-label={tr("Your two-step code (only admin)")} autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <button type="button" className="dash-btn small" data-command="admin.server.selfApprove" disabled={busy || disabled || code.trim().length < 6 || (withReason && why.trim().length < 3)} onClick={() => void go()}>{tr("Approve it myself")}</button>
        </>
      ) : null}
      {notice ? <span role="status"> {notice}</span> : null}
    </span>
  );
}
