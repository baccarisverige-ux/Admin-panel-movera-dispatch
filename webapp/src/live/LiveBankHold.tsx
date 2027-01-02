import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import { switchCodeOf } from "./twoFactor";
import { NOTICE_LABEL, NOTICE_STATE_LABEL, STRIPE_PAYOUTS_TEXT, bankHoldErrorText, hoursOf, hoursProblem, loadBankHold, loadBankHoldSetting, releaseBankHold, saveBankHoldSetting } from "./bankHold";

/**
 * v0.18.226 (contract.json#payoutHold.bankChange): the driver page's bank change pause (apart from the manual "Payouts"
 * box) with Release early (finance.edit, reason), and Payments › Card's "Pause after a bank change" hours
 * (settings.publish, reason). Every value is the server's.
 * v0.18.301 (whoMayShorten): ending the pause early and SHORTER hours are the Super admin's, with a fresh code.
 */
function CodeField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return <label className="field"><span>{tr("Your 6-digit code or a recovery code")}</span><input aria-label={tr("Your 6-digit code")} autoComplete="one-time-code" maxLength={20} value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

export function LiveBankHold({ driverId }: { driverId: string }) {
  const session = useLiveSessionMaybe();
  const canEdit = session?.can("finance.edit") ?? false;
  const isSuper = session?.admin?.role === "super";
  const queries = useQueryClient();
  const key = ["live", "bank-hold", driverId];
  const read = useQuery({ queryKey: key, enabled: Boolean(session), queryFn: () => loadBankHold(session!.client, driverId) });
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const hold = read.data?.hold ?? null;
  const stripePayouts = read.data?.stripePayouts ?? null;
  if (!session || (!hold && !stripePayouts)) return null;
  const release = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await releaseBankHold(session.client, driverId, reason, code);
      setNotice(tr("Released. The driver is paid at the next payout run."));
      setReason("");
      setCode("");
    } catch (error) {
      setNotice(bankHoldErrorText(error));
    } finally {
      await queries.invalidateQueries({ queryKey: key });
      inFlight.current = false;
      setBusy(false);
    }
  };
  const when = (iso: string) => shortDateTime(iso, uiLocale());
  // Fable step 2b: Stripe's own payouts after the pause ended, until the schedule is set back.
  if (!hold) return <section className="fd-box" data-testid="bank-hold"><p className="fd-banner" role="status" data-testid="stripe-payouts">{trx(STRIPE_PAYOUTS_TEXT[stripePayouts!])}</p></section>;
  return (
    <section className="fd-box" data-testid="bank-hold">
      <h3><Landmark size={15} aria-hidden="true" /> {tr("Bank account changed")}</h3>
      <p className="fd-banner red" role="alert">
        {hold.oldLast4
          ? tr("Payouts paused until {0}: bank account changed from •••• {1} to •••• {2}.", [when(hold.until), hold.oldLast4, hold.newLast4])
          : tr("Payouts paused until {0}: first bank account •••• {1} on an active payout account.", [when(hold.until), hold.newLast4])}
        {hold.bankName ? <> · {hold.bankName}</> : null}
      </p>
      {stripePayouts ? <p data-testid="stripe-payouts">{trx(STRIPE_PAYOUTS_TEXT[stripePayouts])}</p> : null}
      <ul className="rd-owed-trips">{hold.notices.map((n) => <li key={n.channel}>{trx(NOTICE_LABEL[n.channel])}: {trx(NOTICE_STATE_LABEL[n.status])}</li>)}</ul>
      {canEdit && !isSuper ? <p className="dx-note">{tr("Only the Super admin can change this.")}</p> : null}
      {canEdit && isSuper ? (
        <>
          <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <CodeField value={code} onChange={setCode} />
          <button type="button" className="dash-btn small ghost" data-command="admin.server.bankHoldRelease" disabled={busy || reason.trim().length < 3 || !switchCodeOf(code, false)} onClick={() => void release()}>{tr("Release early")}</button>
        </>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}

export const BANK_HOLD_SETTING_KEY = ["live", "bank-hold-setting"] as const;

export function LiveBankHoldSetting() {
  const session = useLiveSessionMaybe();
  const canRead = session?.can("finance.read") ?? false;
  const canEdit = session?.can("settings.publish") ?? false;
  const isSuper = session?.admin?.role === "super";
  const queries = useQueryClient();
  const read = useQuery({ queryKey: BANK_HOLD_SETTING_KEY, enabled: Boolean(session) && canRead, queryFn: () => loadBankHoldSetting(session!.client) });
  const [draft, setDraft] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  if (!session || !canRead) return null;
  if (read.error) return <article className="panel" data-testid="bank-hold-setting"><ErrorLine error={read.error} onRetry={() => void read.refetch()} /></article>;
  const shown = read.data;
  if (!shown) return <article className="panel" data-testid="bank-hold-setting"><p className="state-line">{tr("Loading.")}</p></article>;
  const value = draft ?? String(shown.hours);
  const problem = hoursProblem(value);
  const shorter = !problem && hoursOf(value) < shown.hours;
  const save = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await saveBankHoldSetting(session.client, { hours: hoursOf(value), now: shown.hours, reason, code });
      setNotice(tr("Saved. It applies to the next bank change; a running pause keeps its end."));
      setDraft(null);
      setReason("");
      setCode("");
    } catch (error) {
      setNotice(bankHoldErrorText(error));
    } finally {
      // Also after a refusal: the hours on the server may have changed, and "shorter" is measured against them.
      await queries.invalidateQueries({ queryKey: BANK_HOLD_SETTING_KEY });
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <article className="panel" data-testid="bank-hold-setting">
      <h3><Landmark size={16} aria-hidden="true" /> {tr("Pause after a bank change")}</h3>
      <p className="dx-note">{tr("When a driver's bank account for payouts changes, all his payouts wait this many hours, and he is told by app, SMS and e-mail. 0 = off.")}</p>
      <label className="field">
        <span>{tr("Hours")}</span>
        <input aria-label={tr("Hours")} inputMode="numeric" value={value} disabled={!canEdit} data-testid="bank-hold-hours" onChange={(event) => setDraft(event.target.value)} />
        {problem ? <small className="pl-warn">{problem}</small> : null}
      </label>
      {canEdit && shorter && !isSuper ? <p className="dx-note">{tr("Only the Super admin can change this.")}</p> : null}
      {canEdit && draft !== null && (!shorter || isSuper) ? (
        <>
          <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          {shorter ? <CodeField value={code} onChange={setCode} /> : null}
          <button type="button" className="dash-btn small" data-command="admin.server.bankHoldSetting" disabled={busy || Boolean(problem) || reason.trim().length < 3 || (shorter && !switchCodeOf(code, false))} onClick={() => void save()}>{tr("Save")}</button>
        </>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </article>
  );
}
