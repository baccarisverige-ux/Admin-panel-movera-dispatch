import { useRef, useState, type ReactNode } from "react";
import { Landmark } from "lucide-react";
import { tr, type MessageKey } from "../i18n";
import { bankDetailsMode } from "../live/bankDetailsMode";
import { BANK_MODE_WORDS } from "../live/bankDetailsWords";
import { bankPayoutsEditable, bankPayoutsRefusal, bankPayoutsRequest, bankPayoutsWaiting, type BankPayoutsChange, type BankPayoutsRead } from "../live/bankPayouts";
import { BANK_PAYOUTS_WORDS, type BankPayoutsWord } from "../live/bankPayoutsWords";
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
 * `kind` "mode": the same card for how the zone's drivers give their bank (contract.json#driverBankDetails.modeSwitch; on =
 * typed in the app, off = Stripe; live/LiveBankDetailsMode.tsx).
 */
type Kind = "payouts" | "mode";
type Props = { kind?: Kind; read: BankPayoutsRead; role: string | null; zoneName: string; send: (change: BankPayoutsChange) => Promise<void>; undo: () => Promise<void> };

const NOTE: Readonly<Record<Exclude<BankPayoutsRead["state"], "read">, BankPayoutsWord>> = { unread: "unread", no_server: "noServer", country: "perZone", standard: "standard", draft_waiting: "draftWaiting", change_waiting: "changeWaits" };

/** The mode has no sentence for a country's Standard: its card is not shown there (live/LiveBankPayouts.tsx). */
const MODE_WORDS = { ...BANK_MODE_WORDS, perZone: BANK_MODE_WORDS.standard };

/** One literal data-command per kind, so commands/registry.test.ts can read it. */
function ChangeButton({ kind, className, disabled, onClick, children }: { kind: Kind; className: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return kind === "mode"
    ? <button type="button" className={className} data-command="admin.server.bankDetailsMode" disabled={disabled} onClick={onClick}>{children}</button>
    : <button type="button" className={className} data-command="admin.server.bankPayoutsSwitch" disabled={disabled} onClick={onClick}>{children}</button>;
}

export function BankPayoutsCard({ kind = "payouts", read, role, zoneName, send, undo }: Props) {
  const W: Readonly<Record<BankPayoutsWord, MessageKey>> = kind === "mode" ? MODE_WORDS : BANK_PAYOUTS_WORDS;
  const refusal = kind === "mode" ? bankDetailsMode.refusal : bankPayoutsRefusal;
  const id = kind === "mode" ? "bank-mode" : "bank-payouts";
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
      const word = refusal(error);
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
      const word = refusal(error);
      setFailure(word ? tr(W[word]) : errorText(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Card title={tr(W.title)} tone="orange" icon={<Landmark size={18} />} help={read.state === "country" ? undefined : tr(W.help)}>
      {on === null ? null : <p data-testid={`${id}-state`}><b>{on ? tr(W.on) : tr(W.off)}</b></p>}
      {read.state === "read" ? null : <p className="pl-warn" role="status" data-testid={`${id}-note`}>{tr(W[NOTE[read.state]])}</p>}
      {read.state === "change_waiting" ? <p>{`${on ? tr(W.on) : tr(W.off)} → ${read.asked ? tr(W.on) : tr(W.off)}`}</p> : null}
      {read.state === "change_waiting" && read.others ? <p className="pl-warn" role="status">{tr(W.othersWait)}</p> : null}
      {role === "super" || read.state === "country" ? null : <p className="dx-readonly" role="status">{tr(W.superOnly)}</p>}
      <div className="live-actions">
        {editable ? <ChangeButton kind={kind} className="dash-btn small" disabled={false} onClick={() => setAsking(true)}>{on ? tr(W.turnOff) : tr(W.turnOn)}</ChangeButton> : null}
        {waiting.publish ? <ChangeButton kind={kind} className="dash-btn small" disabled={busy} onClick={() => setAsking(true)}>{tr(W.publishWaiting)}</ChangeButton> : null}
        {waiting.undo ? <button type="button" className="dash-btn small ghost" data-command="admin.server.bankPayoutsUndo" disabled={busy} onClick={() => void putBack()}>{tr(W.undoWaiting)}</button> : null}
      </div>
      {failure && !asking ? <p className="state-line live-error" role="alert">{failure}</p> : null}
      {(editable || waiting.publish) && asking ? (
        <Modal open title={on ? tr(W.askOff, [zoneName]) : tr(W.askOn, [zoneName])} onClose={close}>
          <div className="live-form" data-testid={`${id}-dialog`}>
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
              command={kind === "mode" ? "admin.server.bankDetailsMode" : "admin.server.bankPayoutsSwitch"}
            />
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" disabled={busy} onClick={close}>{tr("Cancel")}</button>
              <ChangeButton kind={kind} className="primary-btn" disabled={busy} onClick={() => void change()}>{busy ? tr("Saving.") : on ? tr(W.turnOff) : tr(W.turnOn)}</ChangeButton>
            </div>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}
