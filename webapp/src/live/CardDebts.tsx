import { Fragment, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Wallet } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { liveMoney, shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { KIND_LABEL, RESULT_LABEL, canPauseDebt, canResumeDebt, cardDebtStatusText, debtNotOpen, disputeAttempt, disputeErrorText, loadCardDebts, reasonProblem, writtenOffByReason, writtenOffReasonText, type CardDebtRow, type CardDebtsView } from "./cardDebts";

/**
 * v0.18.228 (contract.json#debtWallet.admin / disputed; owner D1, W1-W3 2026-12-15; P3 step 7): Payments › card money
 * "Card debts" on a server that sends the tries: each debt with its status, tries (n of max), stop reason, last try and
 * the rider's shown balance; a row opens its tries (kind, result, codes, card). "Negative balances": riders whose shown
 * wallet balance is below 0. Pause (disputed) / Resume with a reason (finance.edit; one Idempotency-Key per confirm, the
 * same on a retry). An older server (no tries) keeps the older table (`old`). Every amount and row is the server's.
 */
export const CARD_DEBTS_KEY = ["live", "card-debts"] as const;
const MONEY_KEY = ["live", "card-money"] as const;
const when = (value: string | null) => (value ? shortDateTime(value, uiLocale()) : "—");
const tripLink = (tripId: string) => <Link to={`/trips/${encodeURIComponent(tripId)}`}>{tripId}</Link>;
const riderLink = (riderId: string) => <Link to={`/riders/${encodeURIComponent(riderId)}`}>{riderId}</Link>;
const OFF_SESSION_STOPS = new Set(["authentication_required", "authentication_not_handled"]);

function stopShown(code: string | null): string {
  if (!code) return "—";
  if (code === "max_tries") return tr("Max tries used");
  if (OFF_SESSION_STOPS.has(code)) return tr("The bank asks the rider");
  return tr("Card stopped: {0}", [code]);
}
const triesShown = (d: CardDebtRow) => (d.triesCount === null || d.maxTries === null ? "—" : tr("{0} of {1}", [String(d.triesCount), String(d.maxTries)]));

export function CardDebts({ old }: { old: ReactNode }) {
  const session = useLiveSessionMaybe();
  const view = useQuery({ queryKey: CARD_DEBTS_KEY, enabled: Boolean(session), queryFn: () => loadCardDebts(session!.client) });
  // An older server (no tries in its rows), or while this read is not there yet: the older table.
  if (!session || !view.data || !view.data.serverHasTries) return <>{old}{view.error ? <ErrorLine error={view.error} onRetry={() => void view.refetch()} /> : null}</>;
  return <DebtsView data={view.data} />;
}

function DebtsView({ data }: { data: CardDebtsView }) {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const canEdit = session?.can("finance.edit") ?? false;
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<{ tripId: string; disputed: boolean; reason: string } | null>(null);
  const attempt = useRef<{ tripId: string; disputed: boolean; reason: string; run: ReturnType<typeof disputeAttempt> } | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const start = (d: CardDebtRow, disputed: boolean) => { setForm({ tripId: d.tripId, disputed, reason: "" }); setError(""); setNotice(""); attempt.current = null; };
  const confirm = async () => {
    if (!form || !session || inFlight.current) return;
    const problem = reasonProblem(form.reason);
    if (problem) { setError(trx(problem)); return; }
    // The same confirm sent again (after an error) keeps its key; a changed reason or another debt is a new attempt.
    const a = attempt.current;
    if (!a || a.tripId !== form.tripId || a.disputed !== form.disputed || a.reason !== form.reason) attempt.current = { ...form, run: disputeAttempt(form.tripId, form.disputed, form.reason) };
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await attempt.current!.run.send(session.client);
      setNotice(form.disputed ? tr("Debt paused.") : tr("Debt resumed."));
      setForm(null);
      attempt.current = null;
      await Promise.all([queries.invalidateQueries({ queryKey: CARD_DEBTS_KEY }), queries.invalidateQueries({ queryKey: MONEY_KEY })]);
    } catch (caught) {
      setError(trx(disputeErrorText(caught)));
      // The debt closed meanwhile (paid, waived or written off): reload the stale row.
      if (debtNotOpen(caught)) void queries.invalidateQueries({ queryKey: CARD_DEBTS_KEY });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <article className="panel" data-testid="card-debts">
        <h3><CreditCard size={16} aria-hidden="true" /> {tr("Card debts")}</h3>
        <p className="dx-note">{tr("A card ride the card could not pay in full. The server tries the card once a day (Dispatch › Card debt tries); after the max tries the rider pays with Pay now or the next card ride. Movera credit pays it first. Paused (disputed) debts are not tried.")}</p>
        {writtenOffByReason(data.writtenOff).map((w) => (
          <p key={w.reason} className="dx-note" data-testid="card-written-off">{tr("{0}: {1}", [writtenOffReasonText(w.reason, trx), w.sums.map((s) => tr("{0} (debts: {1})", [liveMoney(s.amount), s.count])).join(" · ")])}</p>
        ))}
        {data.debts.length === 0 ? <p className="state-line">{tr("No card debts.")}</p> : (
          <div className="table-scroll" data-testid="card-debts-scroll"><table className="data-table">
            <thead><tr><th>{tr("Trip")}</th><th>{tr("Rider")}</th><th>{tr("Owed")}</th><th>{tr("Shown balance")}</th><th>{tr("Status")}</th><th>{tr("Tries")}</th><th>{tr("Stopped")}</th><th>{tr("Last try")}</th><th>{tr("Created")}</th><th /></tr></thead>
            <tbody>{data.debts.map((d) => (
              <Fragment key={`${d.tripId}-${d.createdAt}`}>
                <tr data-testid="card-debt">
                  <td>{tripLink(d.tripId)}</td><td>{riderLink(d.riderId)}</td><td>{liveMoney(d.amount)}</td>
                  <td className={d.shownBalance && d.shownBalance.amountMinor < 0 ? "warn" : undefined}>{d.shownBalance ? liveMoney(d.shownBalance) : "—"}</td>
                  <td data-testid="card-debt-status">{cardDebtStatusText(d, trx, when)}{d.disputedReason ? <> · {d.disputedReason}</> : null}</td>
                  <td>{triesShown(d)}</td><td>{stopShown(d.stopReason)}</td><td>{when(d.lastTryAt)}</td><td>{when(d.createdAt)}</td>
                  <td>
                    <div className="op-inline wrap">
                      {d.tries.length > 0 ? <button type="button" data-command="admin.ui.cardDebtTries" className="dash-btn small" aria-expanded={open === d.tripId} onClick={() => setOpen(open === d.tripId ? null : d.tripId)}>{tr("Tries")}</button> : null}
                      {canEdit && canPauseDebt(d) ? <button type="button" data-command="admin.server.cardDebtDispute" className="dash-btn small" disabled={busy} onClick={() => start(d, true)}>{tr("Pause (disputed)")}</button> : null}
                      {canEdit && canResumeDebt(d) ? <button type="button" data-command="admin.server.cardDebtDispute" className="dash-btn small" disabled={busy} onClick={() => start(d, false)}>{tr("Resume")}</button> : null}
                    </div>
                  </td>
                </tr>
                {open === d.tripId ? (
                  <tr data-testid="card-debt-tries"><td colSpan={10}>
                    <table className="data-table">
                      <thead><tr><th>#</th><th>{tr("Kind")}</th><th>{tr("Result")}</th><th>{tr("Bank code")}</th><th>{tr("Card")}</th><th>{tr("When")}</th></tr></thead>
                      <tbody>{d.tries.map((t) => (
                        <tr key={t.n}><td>{t.n}</td><td>{trx(KIND_LABEL[t.kind])}</td><td>{trx(RESULT_LABEL[t.result])}</td><td>{[t.declineCode, t.adviceCode].filter(Boolean).join(" · ") || "—"}</td><td>{t.last4 ? `•••• ${t.last4}` : "—"}</td><td>{when(t.at)}</td></tr>
                      ))}</tbody>
                    </table>
                  </td></tr>
                ) : null}
                {form && form.tripId === d.tripId ? (
                  <tr data-testid="card-debt-dispute"><td colSpan={10}>
                    <div className="op-inline wrap" role="alertdialog" aria-label={form.disputed ? tr("Pause (disputed)") : tr("Resume")}>
                      <b>{form.disputed ? tr("Pause (disputed)") : tr("Resume")}</b>
                      <ConfirmInfo
                        what={form.disputed ? tr("No daily try, next ride or Pay now takes this debt while it is paused. Movera credit does not pay it.") : tr("The debt is open again: the daily tries, the next card ride, Pay now and Movera credit can pay it.")}
                        where={tr("Trip {0}", [form.tripId])}
                        who={tr("Only this rider and this debt. The server keeps the reason in the audit log.")}
                        undo={form.disputed ? tr("Resume on the same row opens it again.") : tr("Pause (disputed) on the same row stops it again.")}
                        command="admin.server.cardDebtDispute"
                      />
                      <input aria-label={tr("Why? (3 to 500 characters)")} placeholder={tr("Why? (3 to 500 characters)")} maxLength={500} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} />
                      <button type="button" className="dash-btn small" data-command="admin.server.dialogConfirm" disabled={busy} onClick={() => void confirm()}>{tr("Confirm")}</button>
                      <button type="button" className="dash-btn small ghost" data-command="admin.server.dialogCancel" disabled={busy} onClick={() => { setForm(null); attempt.current = null; setError(""); }}>{tr("Cancel")}</button>
                    </div>
                  </td></tr>
                ) : null}
              </Fragment>
            ))}</tbody>
          </table></div>
        )}
        {notice ? <p className="state-line" role="status">{notice}</p> : null}
        {error ? <p className="state-line live-error" role="alert">{error}</p> : null}
      </article>
      <article className="panel" data-testid="card-negative-balances">
        <h3><Wallet size={16} aria-hidden="true" /> {tr("Negative balances")}</h3>
        <p className="dx-note">{tr("Riders whose wallet shows below 0: the wallet balance minus the open card debts. Paused (disputed) debts are shown apart.")}</p>
        {data.negativeBalances.length === 0 ? <p className="state-line">{tr("No negative balances.")}</p> : (
          <table className="data-table">
            <thead><tr><th>{tr("Rider")}</th><th>{tr("Wallet")}</th><th>{tr("Card debt")}</th><th>{tr("Disputed")}</th><th>{tr("Shown balance")}</th><th>{tr("Oldest")}</th></tr></thead>
            <tbody>{data.negativeBalances.map((n) => (
              <tr key={`${n.riderId}-${n.currency}`} data-testid="card-negative-balance">
                <td>{riderLink(n.riderId)}</td><td>{liveMoney(n.realBalance)}</td><td>{liveMoney(n.cardDebt)}</td><td>{liveMoney(n.disputed)}</td>
                <td className="warn">{liveMoney(n.shownBalance)}</td><td>{when(n.oldestAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </article>
    </>
  );
}
