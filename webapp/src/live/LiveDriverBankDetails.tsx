import { statusLabel } from "../domain/labels";
import { bankRowState } from "./bankCheck";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Landmark } from "lucide-react";
import { tr, trn, trx, uiLocale } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { NOTICE_LABEL, NOTICE_STATE_LABEL } from "./bankHold";
import { BANK_DETAILS_WORDS as W } from "./bankDetailsWords";
import { bankDetailsRefusal, loadDriverBankDetails, revealDriverBank, revealRequest, type BankNoticeChannel, type FullBank } from "./driverBankDetails";
import { errorText, shortDateTime } from "./format";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { ErrorLine } from "./ui";

/**
 * The driver page's box of the bank the driver typed in the app (contract v0.18.281, contract.json#driverBankDetails): masked,
 * with its pause, its history and its notices (finance.read). A Super admin shows the full number once, with a reason and
 * a fresh code: it is kept in this component only and hidden after 60 seconds. Nothing is shown for a driver without one.
 * Its words are a proposal: words shown to the owner before release.
 */
const CHANNEL: Readonly<Record<BankNoticeChannel, string>> = { ...NOTICE_LABEL, sms_old: W.noticeSmsOld, email_old: W.noticeEmailOld };
/** Groups of four, as on a bank card. */
const grouped = (value: string) => (value.match(/.{1,4}/g) ?? []).join(" ");

export function LiveDriverBankDetails({ driverId }: { driverId: string }) {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const canRead = session?.can("finance.read") ?? false;
  const read = useQuery({ queryKey: ["live", "driver-bank-details", driverId], enabled: Boolean(session) && canRead, queryFn: () => loadDriverBankDetails(session!.client, driverId) });
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [full, setFull] = useState<FullBank | null>(null);
  const inFlight = useRef(false);
  useEffect(() => {
    if (!full) return;
    const timer = setTimeout(() => setFull(null), 60_000);
    return () => clearTimeout(timer);
  }, [full]);
  if (!session || !canRead) return null;
  if (read.error) return <section className="fd-box" data-testid="driver-bank"><h3><Landmark size={15} aria-hidden="true" /> {tr(W.title)}</h3><ErrorLine error={read.error} onRetry={() => void read.refetch()} /></section>;
  const bank = read.data;
  if (!bank) return null;
  const role = session.admin?.role ?? null;
  const when = (iso: string) => shortDateTime(iso, uiLocale());
  const close = () => {
    setAsking(false);
    setReason("");
    setCode("");
    setFailure("");
  };
  const show = async () => {
    if (inFlight.current) return;
    const asked = revealRequest({ role, reason, code });
    if ("refused" in asked) {
      setFailure(tr(asked.refused === "reason" ? W.reasonNeeded : asked.refused === "code" ? W.codeNeeded : W.superOnly));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFailure("");
    try {
      setFull(await revealDriverBank(session.client, driverId, asked.ok));
      close();
      void queries.invalidateQueries({ queryKey: ["audit"] });
    } catch (error) {
      const word = bankDetailsRefusal(error);
      setFailure(word ? tr(W[word]) : errorText(error));
      setCode(""); // a code works once
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const earlier = bank.history.slice(1);
  return (
    <section className="fd-box" data-testid="driver-bank">
      <h3><Landmark size={15} aria-hidden="true" /> {tr(W.title)}</h3>
      {bank.status === "saved" ? (
        <>
          <p data-testid="driver-bank-masked"><b>{bank.bankName ?? bank.country ?? tr("Bank")} •••• {bank.last4}</b> · {tr(W.changed, [when(bank.changedAt)])}</p>
          {bank.holdUntil && !full ? <p className="fd-banner red" role="status">{tr(W.hold, [when(bank.holdUntil)])}</p> : null}
          {bank.nameDiffers && !full ? <p className="fd-banner red" role="alert">{tr(W.nameDiffers)}</p> : null}
        </>
      ) : <p>{tr(W.none)}</p>}
      {bank.notices.length > 0 ? <ul className="rd-owed-trips">{bank.notices.map((n) => <li key={n.channel}>{trx(CHANNEL[n.channel])}: {trx(NOTICE_STATE_LABEL[n.status])}</li>)}</ul> : null}
      {earlier.length > 0 ? (
        <>
          <h4>{tr(W.history)}</h4>
          <ul className="rd-owed-trips" data-testid="driver-bank-history">{earlier.map((h) => <li key={`${h.changedAt} ${h.last4}`}>{h.bankName ?? ""} •••• {h.last4} · {when(h.changedAt)}</li>)}</ul>
        </>
      ) : null}
      {full ? (
        <div data-testid="driver-bank-full" style={{ display: "grid", gap: 8 }}>
          {/* contract.json#driverBankDetails.beforeTyped.revealShowsHold: what stops a payment by hand stands before the number. */}
          {full.state ? <p className={full.state === "approved" ? undefined : "fd-banner red"} role={full.state === "approved" ? undefined : "alert"} data-testid="driver-bank-approval">{tr("Bank details")}: {full.state === "statement_missing" ? tr("Missing bank statement") : statusLabel(bankRowState(null, null, { state: full.state, statement: "in_review" }), "documentStatus")}</p> : null}
          {full.holdUntil ? <p className="fd-banner red" role="alert">{tr(W.hold, [when(full.holdUntil)])}</p> : null}
          {full.manualHold ? <p className="fd-banner red" role="alert">{tr(W.manualHold)}</p> : null}
          {full.nameDiffers ? <p className="fd-banner red" role="alert">{tr(W.nameDiffers)}</p> : null}
          {full.changedAt ? <p>{tr(W.changed, [when(full.changedAt)])}</p> : null}
          <p>{tr(W.holder)}: <b>{full.holderName}</b></p>
          {full.se ? <><p>{tr(W.clearing)}: <b>{full.se.clearingNumber}</b></p><p>{tr(W.account)}: <b>{full.se.accountNumber}</b></p></> : null}
          {full.iban ? <p>IBAN: <b>{grouped(full.iban.iban)}</b></p> : null}
          {full.iban?.bic ? <p>BIC: <b>{full.iban.bic}</b></p> : null}
          <button type="button" className="dash-btn small ghost" data-command="admin.confirm.cancel" onClick={() => setFull(null)}>{tr(W.hide)}</button>
        </div>
      ) : bank.status === "saved" && role === "super" ? (
        <button type="button" className="dash-btn small ghost" data-command="admin.server.bankDetailsReveal" onClick={() => setAsking(true)}>{trn("{0} Reveal", <Eye size={13} aria-hidden="true" />)}</button>
      ) : null}
      {asking ? (
        <Modal open title={tr(W.ask)} onClose={close}>
          <div className="live-form" data-testid="driver-bank-dialog">
            <p>{tr(W.what)}</p>
            {/* info-skip: the reason and the code typed in the dialog, not settings */}
            <label>{tr(W.reason)}<input aria-label={tr(W.reason)} maxLength={300} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} /></label>
            <label>{tr(W.code)}<input aria-label={tr(W.code)} autoComplete="one-time-code" maxLength={20} value={code} disabled={busy} onChange={(event) => setCode(event.target.value)} /></label>
            <ConfirmInfo what={tr(W.what)} where={tr("This page only. Nothing is changed on the account.")} who={tr(W.who)} when={tr("At once, on this page only.")} money={tr(W.money)} undo={tr(W.undo)} command="admin.server.bankDetailsReveal" />
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" disabled={busy} onClick={close}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.server.bankDetailsReveal" disabled={busy} onClick={() => void show()}>{busy ? tr("Loading.") : tr(W.show)}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
