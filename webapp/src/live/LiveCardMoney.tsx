import { lazy, Suspense, useRef, useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeftRight, CreditCard, Gavel, Landmark, PauseCircle } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { liveMoney, shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import { cardAlertTitle, transferRefusedOf } from "./transferRefused";
import { FailedCardRefunds } from "./FailedCardRefunds";
import { ACCOUNT_STATUS_LABEL, CARD_REFUND_RULE, HELD_OUTCOME_LABEL, HELD_REASON_LABEL, LOST_DISPUTE_RULE, closeCardAlert, debtStatusText, loadCardMoney, type CardAlert, type CardMoneyOverview } from "./cardMoney";

// v0.18.228 (admin size budget, Release 3 line-up): the card debt view (CardDebts.tsx + cardDebts.ts) is its own lazy chunk.
const CardDebts = lazy(() => import("./CardDebts").then((module) => ({ default: module.CardDebts })));

/**
 * v0.18.223 Fable 2 M8 (Rule 0, contract.json#cardPayments.adminViews): Payments › card money on live, every row and
 * amount the server's (GET /admin/payments/card, finance.read). Sections: open card alerts (Close, with an optional
 * note: finance.edit), card debts, disputes, held driver shares, Connect transfers and drivers' Connect accounts.
 */
export type CardSection = "alerts" | "debts" | "disputes" | "heldShares" | "transfers" | "accounts";
export const CARD_MONEY_KEY = ["live", "card-money"] as const;

const when = (value: string | null) => (value ? shortDateTime(value, uiLocale()) : "—");
const tripLink = (tripId: string | null) => (tripId ? <Link to={`/trips/${encodeURIComponent(tripId)}`}>{tripId}</Link> : "—");
const driverLink = (driverId: string | null, name?: string) => (driverId ? <Link to={`/drivers/${encodeURIComponent(driverId)}`}>{name || driverId}</Link> : "—");

export function LiveCardMoney({ sections, testId }: { sections: readonly CardSection[]; testId: string }) {
  const session = useLiveSessionMaybe();
  const canRead = session?.can("finance.read") ?? false;
  const list = useQuery({ queryKey: CARD_MONEY_KEY, enabled: Boolean(session) && canRead, queryFn: () => loadCardMoney(session!.client) });
  if (!session) return null;
  if (!canRead) return <article className="panel" data-testid={testId}><p className="state-line">{tr("Your role cannot see this.")}</p></article>;
  if (list.error) return <article className="panel" data-testid={testId}><ErrorLine error={list.error} onRetry={() => void list.refetch()} /></article>;
  if (!list.data) return <article className="panel" data-testid={testId}><p className="state-line">{tr("Loading.")}</p></article>;
  const data = list.data;
  return (
    <div className="pm-card-money" data-testid={testId}>
      {sections.map((section) => <Section key={section} section={section} data={data} />)}
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="state-line">{children}</p>;
}

function Section({ section, data }: { section: CardSection; data: CardMoneyOverview }) {
  // Server #467 (plan job 13): the card refunds that failed, under the card alerts.
  if (section === "alerts") return <><Alerts alerts={data.alerts} /><FailedCardRefunds /></>;
  if (section === "debts") {
    // v0.18.228 (contract.json#debtWallet.admin): the debts with tries, negative balances and Pause; this older table stays for an older server.
    return <Suspense fallback={null}><CardDebts old={(
      <article className="panel" data-testid="card-debts">
        <h3><CreditCard size={16} aria-hidden="true" /> {tr("Card debts")}</h3>
        <p className="dx-note">{tr("A card ride the card could not pay in full. The server retries the card; what is left is taken with the rider's next card ride.")}</p>
        {data.debts.length === 0 ? <Empty>{tr("No card debts.")}</Empty> : (
          <table className="data-table">
            <thead><tr><th>{tr("Trip")}</th><th>{tr("Rider")}</th><th>{tr("Owed")}</th><th>{tr("Status")}</th><th>{tr("Retries")}</th><th>{tr("Next retry")}</th><th>{tr("Created")}</th><th>{tr("Paid")}</th></tr></thead>
            <tbody>{data.debts.map((d) => (
              <tr key={`${d.tripId}-${d.createdAt}`} data-testid="card-debt">
                <td>{tripLink(d.tripId)}</td><td><Link to={`/riders/${encodeURIComponent(d.riderId)}`}>{d.riderId}</Link></td><td>{liveMoney(d.amount)}</td>
                <td data-testid="card-debt-status">{debtStatusText(d, trx, when)}</td><td>{d.retries}</td><td>{when(d.nextRetryAt)}</td><td>{when(d.createdAt)}</td><td>{when(d.paidAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </article>
    )} /></Suspense>;
  }
  if (section === "disputes") {
    return (
      <article className="panel" data-testid="card-disputes">
        <h3><Gavel size={16} aria-hidden="true" /> {tr("Card disputes")}</h3>
        <p className="dx-note" data-testid="card-dispute-rule">{tr(LOST_DISPUTE_RULE)}</p>
        {data.disputes.length === 0 ? <Empty>{tr("No card disputes.")}</Empty> : (
          <table className="data-table">
            <thead><tr><th>{tr("Dispute")}</th><th>{tr("Trip")}</th><th>{tr("Disputed")}</th><th>{tr("Reason")}</th><th>{tr("Status")}</th><th>{tr("Opened")}</th><th>{tr("Closed")}</th><th>{tr("Taken from the driver")}</th></tr></thead>
            <tbody>{data.disputes.map((d) => (
              <tr key={d.disputeId} data-testid="card-dispute">
                <td>{d.disputeId}</td><td>{tripLink(d.tripId)}</td><td>{liveMoney(d.amount)}</td><td>{d.reason ?? "—"}</td><td>{d.status}</td>
                <td>{when(d.createdAt)}</td><td>{when(d.closedAt)}</td><td>{liveMoney(d.driverShareTaken)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </article>
    );
  }
  if (section === "heldShares") {
    return (
      <article className="panel" data-testid="card-held-shares">
        <h3><PauseCircle size={16} aria-hidden="true" /> {tr("Held driver shares")}</h3>
        <p className="dx-note">{tr("A driver's share of a card ride held out of his weekly transfer: while a dispute is open, or until the ride's money is settled at Stripe.")}</p>
        {data.heldShares.length === 0 ? <Empty>{tr("No held driver shares.")}</Empty> : (
          <table className="data-table">
            <thead><tr><th>{tr("Trip")}</th><th>{tr("Driver")}</th><th>{tr("Held")}</th><th>{tr("Why")}</th><th>{tr("Kept by Movera")}</th><th>{tr("Outcome")}</th><th>{tr("Sent")}</th><th>{tr("Created")}</th></tr></thead>
            <tbody>{data.heldShares.map((h) => (
              <tr key={`${h.payoutId}-${h.tripId}`} data-testid="card-held-share">
                <td>{tripLink(h.tripId)}</td><td>{driverLink(h.driverId)}</td><td>{liveMoney(h.amount)}</td><td>{h.reason ? trx(HELD_REASON_LABEL[h.reason]) : "—"}</td>
                <td>{liveMoney(h.kept)}</td><td>{h.outcome ? trx(HELD_OUTCOME_LABEL[h.outcome]) : tr("Still held")}</td><td>{when(h.releasedAt)}</td><td>{when(h.createdAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </article>
    );
  }
  if (section === "transfers") {
    return (
      <article className="panel" data-testid="card-transfers">
        <h3><ArrowLeftRight size={16} aria-hidden="true" /> {tr("Card transfers to drivers")}</h3>
        <p className="dx-note">{tr("Weekly Stripe Connect transfers of drivers' card rides. Reversed = taken back by Stripe.")}</p>
        {data.transfers.length === 0 ? <Empty>{tr("No card transfers.")}</Empty> : (
          <table className="data-table">
            <thead><tr><th>{tr("Driver")}</th><th>{tr("Payout")}</th><th>{tr("Transfer")}</th><th>{tr("Sent")}</th><th>{tr("Reversed")}</th><th>{tr("Created")}</th></tr></thead>
            <tbody>{data.transfers.map((t) => (
              <tr key={t.transferId} data-testid="card-transfer">
                <td>{driverLink(t.driverId)}</td><td>{t.payoutId}</td><td>{t.transferId}</td><td>{liveMoney(t.amount)}</td>
                <td className={t.reversed.amountMinor > 0 ? "warn" : undefined}>{liveMoney(t.reversed)}</td><td>{when(t.createdAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </article>
    );
  }
  return (
    <article className="panel" data-testid="card-accounts">
      <h3><Landmark size={16} aria-hidden="true" /> {tr("Drivers' Stripe accounts")}</h3>
      <p className="dx-note">{tr("Pending: the driver has not finished Stripe onboarding; his card share is kept and paid in the first weekly payout after the account is active.")}</p>
      {data.accounts.length === 0 ? <Empty>{tr("No driver Stripe accounts.")}</Empty> : (
        <table className="data-table">
          <thead><tr><th>{tr("Driver")}</th><th>{tr("Status")}</th><th>{tr("Created")}</th><th>{tr("Updated")}</th></tr></thead>
          <tbody>{data.accounts.map((a) => (
            <tr key={a.driverId} data-testid="card-account">
              <td>{driverLink(a.driverId, a.firstName)}</td><td>{trx(ACCOUNT_STATUS_LABEL[a.status])}</td><td>{when(a.createdAt)}</td><td>{when(a.updatedAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </article>
  );
}

function Alerts({ alerts }: { alerts: readonly CardAlert[] }) {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const canEdit = session?.can("finance.edit") ?? false;
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  // One close at a time, even on a fast double click (state updates are not instant).
  const inFlight = useRef(false);
  const close = async (alertKey: string) => {
    if (inFlight.current || !session) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      await closeCardAlert(session.client, alertKey, notes[alertKey] ?? "");
      setNotes((all) => ({ ...all, [alertKey]: "" }));
      setNotice(tr("Alert closed."));
      await queries.invalidateQueries({ queryKey: CARD_MONEY_KEY });
    } catch (caught) {
      setError(caught);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <article className="panel" data-testid="card-alerts">
      <h3><AlertTriangle size={16} aria-hidden="true" /> {tr("Card alerts")}</h3>
      <p className="dx-note">{tr("Failed refunds, disputes, reversed or failed transfers and a low Stripe balance. Close an alert when it is handled.")}</p>
      <p className="dx-note">{tr(CARD_REFUND_RULE)}</p>
      {alerts.length === 0 ? <Empty>{tr("No open card alerts.")}</Empty> : (
        <ul className="pm-list" aria-label={tr("Card alerts")}>
          {alerts.map((a) => (
            <li key={a.alertKey} data-testid="card-alert">
              {/* Fable security H1: a transfer_refused alert names its payout and links to it (Mark as paid with a reason). */}
              <b>{cardAlertTitle(a)}</b> · {when(a.createdAt)}
              {transferRefusedOf(a.alertKey) ? <> · <Link to={`/payouts?payout=${encodeURIComponent(transferRefusedOf(a.alertKey)!.payoutId)}`} data-testid="card-alert-payout">{tr("Open payout")}</Link></> : null}
              {a.tripId ? <> · {tr("Trip")} {tripLink(a.tripId)}</> : null}
              {a.driverId ? <> · {tr("Driver")} {driverLink(a.driverId)}</> : null}
              {/* The server's own detail line: ids and amounts, not translated. */}
              {a.detail ? <small className="dx-note" lang="en" style={{ flexBasis: "100%" }}>{a.detail}</small> : null}
              {a.closedAt ? <> · {tr("Closed {0}", [when(a.closedAt)])}</> : canEdit ? (
                <div className="op-inline wrap">
                  <input aria-label={tr("Note (optional)")} maxLength={1000} placeholder={tr("Note (optional)")} value={notes[a.alertKey] ?? ""} onChange={(event) => setNotes((all) => ({ ...all, [a.alertKey]: event.target.value }))} />
                  <button type="button" className="dash-btn small" data-command="admin.server.cardAlertClose" disabled={busy} onClick={() => void close(a.alertKey)}>{tr("Close alert")}</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {error ? <ErrorLine error={error} /> : null}
    </article>
  );
}
