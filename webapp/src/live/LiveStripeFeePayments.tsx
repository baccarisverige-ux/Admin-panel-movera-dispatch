import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { tr, trn } from "../i18n";
import { ApiError } from "../api/httpClient";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { errorText, liveMoney } from "./format";
import { loadFeePayments, loadStripeServerStatus, paidTwiceOf, refundableOf, refundFeePayment, STRIPE_STATUS_LABEL, type StripeFeePayment, stripeServerStatusOf, stripeStatusIsProblem, stripeStatusText } from "./stripeFeePayments";
import { refundAnswerText } from "./secondApproval"; import { SelfApproveCode } from "./LiveSecondApproval"; // v0.18.226 P1 step 4 (adminApproval)

/**
 * v0.18.136 stripeFees (DRAFT, Stripe test or live keys; area c50; owner 2026-11-20 "So we use stripe"): the rider's card
 * payments of owed fees, their Stripe status, the "Paid twice" list and the Refund button (finance.edit, with a reason).
 * The status comes from the server (its signed webhook); the amounts are the server's.
 */
export function LiveStripeFeePayments({ riderId }: { riderId: string }) {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const canRead = session?.can("finance.read") ?? false;
  const canEdit = session?.can("finance.edit") ?? false;
  const key = ["live", "stripe-fee-payments", riderId];
  const list = useQuery({ queryKey: key, enabled: Boolean(session) && canRead, queryFn: () => loadFeePayments(session!.client, riderId) });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  // Money review MUST 1: one refund at a time, even on a fast double click (state updates are not instant).
  const inFlight = useRef(false);
  const [notice, setNotice] = useState("");
  const items = list.data ?? [];
  if (!canRead || items.length === 0) return null;
  const twice = paidTwiceOf(items);
  const refundable = new Set(refundableOf(items).map((p) => p.paymentIntentId));
  const readAgain = () => queries.invalidateQueries({ queryKey: key });
  /** A refusal is said after the list was read again; without an answer the words do not wait for it. */
  const afterRefusal = async (error: unknown) => {
    const read = readAgain();
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) await read;
  };
  const refund = async (tripId: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const answer = await refundFeePayment(session!.client, riderId, tripId, reason);
      setNotice(refundAnswerText(answer, tr("Refund sent. The money goes back to the card."))); // v0.18.226 P1 step 4
      setReason("");
      await readAgain();
    } catch (error) {
      await afterRefusal(error);
      setNotice(errorText(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  /** With the own code: as the ordinary Refund. A row that is gone after the read takes its words with it, so the list says them. */
  const refundWithCode = async (p: StripeFeePayment, secondFactor: Parameters<typeof refundFeePayment>[4]) => {
    const sayIfGone = (text: string) => {
      const still = refundableOf(queries.getQueryData<StripeFeePayment[]>(key) ?? []).some((one) => one.paymentIntentId === p.paymentIntentId);
      setNotice(still ? "" : text);
    };
    try {
      const answer = await refundFeePayment(session!.client, riderId, p.tripId, reason, secondFactor);
      setReason("");
      await readAgain();
      sayIfGone(refundAnswerText(answer, tr("Refund sent. The money goes back to the card.")));
      return answer;
    } catch (error) {
      await afterRefusal(error);
      sayIfGone(errorText(error));
      throw error;
    }
  };
  return (
    <section className="fd-box" data-testid="live-stripe-fee-payments">
      <h3>{trn("{0} Card payments of fees", <CreditCard size={16} aria-hidden="true" />)}</h3>
      {twice.length ? (
        <ul className="fd-banner red" role="alert" data-testid="stripe-paid-twice" aria-label={tr("Paid twice")}>
          {twice.map((p) => <li key={p.paymentIntentId}>{p.tripId} · {tr("Paid twice: refund {0}.", [liveMoney(p.overpaid ?? p.amount)])}</li>)}
        </ul>
      ) : null}
      <ul className="rd-owed-trips">
        {items.map((p) => (
          <li key={p.paymentIntentId} data-testid="stripe-fee-payment">
            {p.tripId} · {liveMoney(p.amount)} · <b>{tr(STRIPE_STATUS_LABEL[p.status] as Parameters<typeof tr>[0])}</b>
            {p.paidTwice ? <> · {tr("Paid twice")}</> : null}
            {p.amountMismatch ? <> · {tr("Amount differs: check in Stripe.")}</> : null}
            {canEdit && refundable.has(p.paymentIntentId) ? <button type="button" className="dash-btn small ghost" disabled={busy || !reason.trim()} data-command="admin.server.feeStripeRefund" title={liveMoney(p.paidTwice && p.overpaid ? p.overpaid : p.amount)} onClick={() => void refund(p.tripId)}>{tr("Refund")}</button> : null}
            {canEdit && refundable.has(p.paymentIntentId) ? <SelfApproveCode disabled={busy || !reason.trim()} doneText={tr("Refund sent. The money goes back to the card.")} send={(secondFactor) => refundWithCode(p, secondFactor)} /> : null}
          </li>
        ))}
      </ul>
      {canEdit && refundable.size ? <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label> : null}
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}

/**
 * Stripe live mode (owner 2026-11-21, contract.json#stripeFees.status): the server's Stripe mode under Card payment of
 * fees: "Stripe: Live …", "Stripe: Test …" or "Stripe: Off. <reason>". Only for an admin with finance.read.
 */
export function LiveStripeStatus() {
  const session = useLiveSessionMaybe();
  const canRead = session?.can("finance.read") ?? false;
  const status = useQuery({ queryKey: ["stripe-server-status"], enabled: Boolean(session) && canRead, queryFn: () => loadStripeServerStatus(session!.client), staleTime: 60_000 });
  if (!canRead) return null;
  const shown = status.data ?? (status.isError ? stripeServerStatusOf(null) : null);
  if (!shown) return null;
  return <small data-testid="stripe-server-status" className={stripeStatusIsProblem(shown) ? "pl-warn" : undefined}>{tr(stripeStatusText(shown) as Parameters<typeof tr>[0])}</small>;
}
