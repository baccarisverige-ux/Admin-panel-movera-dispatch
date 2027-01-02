import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { liveMoney, shortDate } from "./format";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { DecisionDialog, ErrorLine } from "./ui";
import { ApiError } from "../api/httpClient";
import { pendingOf } from "./secondApproval"; // v0.18.226 Part B
import { SelfApproveCode } from "./LiveSecondApproval";
import { useSentText } from "../ui/sentText";
import { moneyPost } from "./moneyKey";
import {
  ADJUSTMENT_TYPES, ADJUSTMENT_TYPE_LABEL, DEBT_STATE_LABEL, adjustmentBody, adjustmentPath, cashShown, debtShown, driverPayoutsKey, driverPayoutsPath,
  heldLine, payoutShown, readWaitingAdjustments, savedAdjustment, waitingAdjustments, waitingAdjustmentsKey, withJustSaved,
  type AdjustmentBody, type AdjustmentDraft, type PayoutAdjustment, type WeeklyPayout,
} from "./payoutAdjustments";

/** B: "Add or take money" for ONE driver; its parent gives it key={driverId}, so a typed draft never moves to another driver. */
function AdjustmentForm({ driverId, currency, driverName }: { driverId: string; currency: string; driverName: string }) {
  const live = useLiveSessionMaybe();
  const queryClient = useQueryClient();
  const canEdit = live?.can("finance.edit") ?? false;
  const [kind, setKind] = useState<Pick<AdjustmentDraft, "sign" | "currency" | "type">>({ sign: "add", currency, type: "correction" });
  const amount = useSentText("");
  const reason = useSentText("");
  const tripId = useSentText("");
  const draft: AdjustmentDraft = { ...kind, amount: amount.text, reason: reason.text, tripId: tripId.text };
  /** After an answer: only what was sent goes, never what is typed since. */
  const taken = () => { amount.taken(); reason.taken(); tripId.taken(); };
  const [asking, setAsking] = useState<AdjustmentBody | null>(null);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const typed = (change: () => void) => { change(); setProblem(""); setNotice(""); };
  function ask() {
    const body = adjustmentBody(draft);
    if ("problem" in body) { setProblem(trx(body.problem)); return; }
    setAsking(body);
  }
  async function send() {
    let answer: unknown;
    try {
      answer = await moneyPost<unknown>(live!.client, `payout-adjustment:${driverId}`, adjustmentPath(driverId), { ...asking, approvalAware: true }); // v0.18.226 Part B
    } catch (error) {
      // D: 409 duplicate_adjustment = the same one is already waiting: the dialog says so; the list is read again.
      if (error instanceof ApiError && error.reason === "duplicate_adjustment") void queryClient.invalidateQueries({ queryKey: waitingAdjustmentsKey(driverId) });
      throw error;
    }
    // v0.18.226 Part B (contract.json#adminApproval.partB): over the maximum it waits for a second admin; nothing is saved yet.
    if (pendingOf(answer)) {
      setKey(crypto.randomUUID());
      setNotice(tr("Over the limit: waiting for a second admin."));
      return;
    }
    // E/D: shown at once under "Next payout", then confirmed from the server (payoutId null until the payout run).
    const line = savedAdjustment(answer, asking!, `local-${key}`, new Date().toISOString());
    queryClient.setQueryData<PayoutAdjustment[]>(waitingAdjustmentsKey(driverId), (server) => withJustSaved(server, line));
    setKey(crypto.randomUUID());
    taken();
    setNotice(tr("Saved. It is in the driver's next payout."));
    await Promise.all([queryClient.invalidateQueries({ queryKey: driverPayoutsKey(driverId) }), queryClient.invalidateQueries({ queryKey: waitingAdjustmentsKey(driverId) })]);
  }
  return (
    <>
      <h4>{tr("Add or take money")}</h4>
      <p className="fine">{tr("Goes into the driver's next payout and shows in his wallet under Other, with your reason.")}</p>
      <div className="fd-action-row" data-testid="payout-adjust-form">
        <label><span>{tr("Add or take")}</span>
          <select aria-label={tr("Add or take")} value={draft.sign} disabled={!canEdit} onChange={(e) => typed(() => setKind((k) => ({ ...k, sign: e.target.value as AdjustmentDraft["sign"] })))}>
            <option value="add">{tr("Add money (+)")}</option><option value="take">{tr("Take money (−)")}</option>
          </select></label>
        <label><span>{tr("Amount")} ({draft.currency})</span><input inputMode="decimal" aria-label={tr("Amount")} value={draft.amount} disabled={!canEdit} onInput={amount.touched} onChange={(e) => typed(() => amount.type(e.target.value))} /></label>
        <label><span>{tr("Type")}</span>
          <select aria-label={tr("Type")} value={draft.type} disabled={!canEdit} onChange={(e) => typed(() => setKind((k) => ({ ...k, type: e.target.value as AdjustmentDraft["type"] })))}>
            {ADJUSTMENT_TYPES.map((t) => <option key={t} value={t}>{trx(ADJUSTMENT_TYPE_LABEL[t])}</option>)}
          </select></label>
        <label className="fd-reason"><span>{tr("Reason")}</span><input type="text" maxLength={300} aria-label={tr("Reason")} value={draft.reason} disabled={!canEdit} onChange={(e) => typed(() => reason.type(e.target.value))} /></label>
        <label><span>{tr("Trip (optional)")}</span><input type="text" aria-label={tr("Trip (optional)")} value={draft.tripId} disabled={!canEdit} onChange={(e) => typed(() => tripId.type(e.target.value))} /></label>
        <button type="button" className="dash-btn" data-command="admin.server.payoutAdjustment" disabled={!canEdit} title={canEdit ? undefined : tr("Your role cannot change this.")} onClick={ask}>{tr("Save")}</button>
      </div>
      {/* v0.18.226 Part B (contract.json#adminApproval.partB): the only admin approves an adjustment over the maximum with their own code. */}
      <SelfApproveCode disabled={!canEdit || "problem" in adjustmentBody(draft)} doneText={tr("Saved. It is in the driver's next payout.")} send={async (secondFactor) => {
        const body = adjustmentBody(draft);
        if ("problem" in body) throw new Error(trx(body.problem));
        const answer = await moneyPost<unknown>(live!.client, `payout-adjustment:${driverId}`, adjustmentPath(driverId), { ...body, approvalAware: true, secondFactor });
        taken();
        await Promise.all([queryClient.invalidateQueries({ queryKey: driverPayoutsKey(driverId) }), queryClient.invalidateQueries({ queryKey: waitingAdjustmentsKey(driverId) })]);
        return answer;
      }} />
      {problem ? <p role="alert" className="pl-warn">{problem}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <DecisionDialog
        open={asking !== null}
        command="admin.server.payoutAdjustment"
        title={tr("Add or take money for {0}", [driverName])}
        who={driverName}
        summary={asking ? <>{trx(ADJUSTMENT_TYPE_LABEL[asking.type])} · <strong>{liveMoney(asking.amount)}</strong> · {asking.reason}{asking.tripId ? ` · ${asking.tripId}` : ""}</> : null}
        money={asking ? liveMoney(asking.amount) : undefined}
        confirmLabel={tr("Save")}
        note="none"
        danger={(asking?.amount.amountMinor ?? 0) < 0}
        onClose={() => setAsking(null)}
        onConfirm={send}
      />
    </>
  );
}

/**
 * DRIVER-WALLET-PAYOUT-DETAILS (owner 2026-12-14): the driver page lists his weekly payouts with the server's lines
 * (rides and tips, other, cash, Movera gets, payout, paid date) and "Add or take money" with a reason, sent after a
 * confirm dialog (POST /admin/drivers/{driverId}/payout-adjustments, finance.edit, audited, idempotent). The money goes
 * into his next payout and shows in his wallet under "Other".
 */
export function LiveDriverPayouts({ driverId, currency, driverName }: { driverId: string; currency: string; driverName: string }) {
  const live = useLiveSessionMaybe();
  const canRead = live?.can("finance.read") ?? false;
  const payouts = useQuery({
    queryKey: driverPayoutsKey(driverId),
    enabled: Boolean(live) && canRead,
    queryFn: () => live!.client.json<{ items: WeeklyPayout[] }>(driverPayoutsPath(driverId)),
  });
  // D: the adjustments not in a payout yet are the server's (GET payout-adjustments, finance.read): a reload or another
  // admin sees them too.
  const pending = useQuery({
    queryKey: waitingAdjustmentsKey(driverId),
    enabled: Boolean(live) && canRead,
    queryFn: () => readWaitingAdjustments(live!.client, driverId),
  });
  if (!live || !canRead) return null;
  const items = payouts.data?.items ?? [];
  const waiting = waitingAdjustments(pending.data ?? [], items);
  const waitingTotal = waiting.length && waiting.every((a) => a.amount.currency === waiting[0]!.amount.currency) ? { amountMinor: waiting.reduce((sum, a) => sum + a.amount.amountMinor, 0), currency: waiting[0]!.amount.currency } : null;
  const lineText = (a: PayoutAdjustment) => `${trx(ADJUSTMENT_TYPE_LABEL[a.type])}: ${a.label}${a.tripId ? ` · ${a.tripId}` : ""} ${a.amount.amountMinor > 0 ? "+" : ""}${liveMoney(a.amount)}`;
  const day = (iso: string) => shortDate(iso, uiLocale());
  // Wallet follow-up 2 (#255 breakdown.held): the part of the card transfer held out and sent in a later transfer.
  const heldText = (p: WeeklyPayout) => {
    const line = heldLine(p.breakdown?.held);
    return line ? <small className="fine" data-testid="payout-held" style={{ display: "block" }}>{tr(line.text, [liveMoney(line.amount)])}</small> : null;
  };
  const lastDay = (iso: string) => shortDate(new Date(Date.parse(iso) - 1000).toISOString(), uiLocale());
  // v0.18.263: a cleaning fee is no longer in Rides and tips; its own column, only when a payout has one.
  const hasCleaning = items.some((p) => p.breakdown?.cleaningFee);
  return (
    <section className="fd-box" data-testid="driver-payouts">
      <h3><Wallet size={15} aria-hidden="true" /> {tr("Weekly payouts")}</h3>
      {payouts.error ? <ErrorLine error={payouts.error} /> : null}
      {pending.error ? <ErrorLine error={pending.error} /> : null}
      {items.length === 0 && waiting.length === 0 && payouts.isSuccess ? <p className="fine">{tr("No payouts yet.")}</p> : null}
      {items.length || waiting.length ? (
        <table className="dx-table" data-testid="driver-payouts-table">
          <thead><tr>
            <th scope="col">{tr("Week")}</th><th scope="col">{tr("Status")}</th>
            <th scope="col" className="num">{tr("Rides and tips")}</th>{hasCleaning ? <th scope="col" className="num">{tr("Cleaning fee")}</th> : null}<th scope="col" className="num">{tr("Other")}</th>
            <th scope="col" className="num">{tr("Cash received")}</th><th scope="col" className="num">{tr("Debt")}</th><th scope="col" className="num">{tr("Movera gets")}</th>
            <th scope="col" className="num">{tr("Payout")}</th>
          </tr></thead>
          <tbody>
            {waiting.length ? (
              <tr data-testid="driver-payouts-next">
                <td>{tr("Next payout")}</td>
                <td>{tr("Not run yet")}</td>
                <td className="num">—</td>{hasCleaning ? <td className="num">—</td> : null}
                <td className={`num${(waitingTotal?.amountMinor ?? 0) < 0 ? " minus" : ""}`}>{waitingTotal ? liveMoney(waitingTotal) : "—"}</td>
                <td className="num">—</td><td className="num">—</td><td className="num">—</td><td className="num">—</td>
              </tr>
            ) : null}
            {items.map((p) => (
              <tr key={p.payoutId}>
                <td>{day(p.periodStart)} – {lastDay(p.periodEnd)}</td>
                <td>{p.status === "paid" ? `${tr("Paid")}${p.paidAt ? ` ${day(p.paidAt)}` : ""}` : tr("Waiting")}</td>
                <td className="num">{liveMoney(p.breakdown?.ridesAndTips)}</td>
                {hasCleaning ? <td className="num" data-testid="payout-cleaning-fee">{p.breakdown?.cleaningFee ? liveMoney(p.breakdown.cleaningFee) : "—"}</td> : null}
                <td className={`num${(p.breakdown?.other?.amountMinor ?? 0) < 0 ? " minus" : ""}`} title={(p.adjustments ?? []).map((a) => `${trx(ADJUSTMENT_TYPE_LABEL[a.type])}: ${a.label} ${liveMoney(a.amount)}`).join("\n") || undefined}>{p.breakdown?.other ? liveMoney(p.breakdown.other) : "—"}</td>
                {/* D: cash he already has and his debt are taken off the payout: shown with a minus (settled debt is +). */}
                <td className={`num${(p.breakdown?.cashReceived?.amountMinor ?? 0) > 0 ? " minus" : ""}`}>{liveMoney(cashShown(p.breakdown?.cashReceived))}</td>
                <td className={`num${(debtShown(p.breakdown?.debt)?.amountMinor ?? 0) < 0 ? " minus" : ""}`} title={p.breakdown?.debt ? trx(DEBT_STATE_LABEL[p.breakdown.debt.state]) : undefined}>{p.breakdown?.debt ? `${liveMoney(debtShown(p.breakdown.debt))} · ${trx(DEBT_STATE_LABEL[p.breakdown.debt.state])}` : "—"}</td>
                <td className="num">{liveMoney(p.breakdown?.moveraGets)}</td>
                {/* C: what he gets: the debt from last week is not inside Payout.amount, so it is taken off here. */}
                <td className="num"><strong>{liveMoney(payoutShown(p))}</strong>{heldText(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {waiting.length ? (
        <div data-testid="waiting-adjustments">
          <p className="fine">{tr("Saved, not in a payout yet: it goes into the next payout run.")}</p>
          <ul>{waiting.map((a) => <li key={a.adjustmentId} className={a.amount.amountMinor < 0 ? "minus" : undefined}>{lineText(a)}</li>)}</ul>
        </div>
      ) : null}
      {/* B: the form is the driver's own (key = driverId): nothing typed for one driver shows on another. */}
      <AdjustmentForm key={driverId} driverId={driverId} currency={currency} driverName={driverName} />
    </section>
  );
}
