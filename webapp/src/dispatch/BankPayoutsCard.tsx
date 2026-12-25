import { useRef, useState } from "react";
import { Landmark } from "lucide-react";
import { tr } from "../i18n";
import { bankPayoutsEditable, bankPayoutsRefusal, bankPayoutsRequest, bankPayoutsWaiting, type BankPayoutsChange, type BankPayoutsRead } from "../live/bankPayouts";
import { BANK_PAYOUTS_WORDS as W, type BankPayoutsWord } from "../live/bankPayoutsWords";
import { errorText } from "../live/format";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { Card } from "./fields";

/**
 * The zone's switch for bank payouts (contract.json#bankPayouts), shown to every admin with the value the server has
 * (live/bankPayouts.ts). Only a Super admin changes it, with a reason and a fresh code. The card sends nothing itself:
 * `send` does, and answers when the server has saved; the page then reads the value again.
 * A saved change that is not live is shown with "publish or undo". On Dispatch, Rides & stops (live/LiveBankPayouts.tsx).
 * Its words are a proposal: words shown to the owner before release.
 */
type Props = { read: BankPayoutsRead; role: string | null; zoneName: string; send: (change: BankPayoutsChange) => Promise<void>; undo: () => Promise<void> };

const NOTE: Readonly<Record<Exclude<BankPayoutsRead["state"], "read">, BankPayoutsWord>> = { unread: "unread", no_server: "noServer", country: "perZone", standard: "standard", draft_waiting: "draftWaiting", change_waiting: "changeWaits" };

export function BankPayoutsCard({ read, role, zoneName, send, undo }: Props) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const inFlight = useRef(false);
  const editable = bankPayoutsEditable(read, role);
  const waiting = bankPayoutsWaiting(read, role);
  const on = "on" in read ? read.on : null;

  const close = () => {
    setAsking(false);
    setReason("");
    setCode("");
    setFailure("");
  };
  const change = async () => {
    if (inFlight.current) return;
    const asked = bankPayoutsRequest({ read, role, on: !on, reason, code });
    if ("refused" in asked) {
      setFailure(tr(asked.refused === "reason" ? W.reasonNeeded : asked.refused === "code" ? W.codeNeeded : W.notSaved));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFailure("");
    try {
      await send(asked.ok);
      close();
    } catch (error) {
      const word = bankPayoutsRefusal(error);
      setFailure(word ? tr(W[word]) : errorText(error));
      setCode(""); // a code works once
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const putBack = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure("");
    try {
      await undo();
    } catch (error) {
      const word = bankPayoutsRefusal(error);
      setFailure(word ? tr(W[word]) : errorText(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Card title={tr(W.title)} tone="orange" icon={<Landmark size={18} />} help={read.state === "country" ? undefined : tr(W.help)}>
      {on === null ? null : <p data-testid="bank-payouts-state"><b>{on ? tr(W.on) : tr(W.off)}</b></p>}
      {read.state === "read" ? null : <p className="pl-warn" role="status" data-testid="bank-payouts-note">{tr(W[NOTE[read.state]])}</p>}
      {read.state === "change_waiting" ? <p>{`${on ? tr(W.on) : tr(W.off)} → ${read.asked ? tr(W.on) : tr(W.off)}`}</p> : null}
      {read.state === "change_waiting" && read.others ? <p className="pl-warn" role="status">{tr(W.othersWait)}</p> : null}
      {role === "super" || read.state === "country" ? null : <p className="dx-readonly" role="status">{tr(W.superOnly)}</p>}
      <div className="live-actions">
        {editable ? <button type="button" className="dash-btn small" data-command="admin.server.bankPayoutsSwitch" onClick={() => setAsking(true)}>{on ? tr(W.turnOff) : tr(W.turnOn)}</button> : null}
        {waiting.publish ? <button type="button" className="dash-btn small" data-command="admin.server.bankPayoutsSwitch" disabled={busy} onClick={() => setAsking(true)}>{tr(W.publishWaiting)}</button> : null}
        {waiting.undo ? <button type="button" className="dash-btn small ghost" data-command="admin.server.bankPayoutsUndo" disabled={busy} onClick={() => void putBack()}>{tr(W.undoWaiting)}</button> : null}
      </div>
      {failure && !asking ? <p className="state-line live-error" role="alert">{failure}</p> : null}
      {(editable || waiting.publish) && asking ? (
        <Modal open title={on ? tr(W.askOff, [zoneName]) : tr(W.askOn, [zoneName])} onClose={close}>
          <div className="live-form" data-testid="bank-payouts-dialog">
            <p>{on ? tr(W.whatOff) : tr(W.whatOn)}</p>
            {/* info-skip: the reason and the code typed in the dialog, not settings */}
            <label>{tr(W.reason)}<input aria-label={tr(W.reason)} maxLength={300} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} /></label>
            <label>{tr(W.code)}<input aria-label={tr(W.code)} autoComplete="one-time-code" maxLength={20} value={code} disabled={busy} onChange={(event) => setCode(event.target.value)} /></label>
            <ConfirmInfo
              what={on ? tr(W.whatOff) : tr(W.whatOn)}
              change={`${tr(W.title)}: ${on ? tr(W.on) : tr(W.off)} → ${on ? tr(W.off) : tr(W.on)}`}
              where={tr(W.where, [zoneName])}
              who={tr(W.who)}
              when={tr(W.when)}
              money={on ? tr(W.whatOff) : tr(W.whatOn)}
              undo={tr(W.undo)}
              command="admin.server.bankPayoutsSwitch"
            />
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" disabled={busy} onClick={close}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.server.bankPayoutsSwitch" disabled={busy} onClick={() => void change()}>{busy ? tr("Saving.") : on ? tr(W.turnOff) : tr(W.turnOn)}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}
