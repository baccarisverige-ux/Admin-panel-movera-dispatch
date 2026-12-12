import { useState } from "react";
import { tr, trx } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { SettingInfo } from "../ui/SettingInfo";
import { savePublish, type ConfigHttp, type Draft } from "./configDocs";
import { errorText } from "./format";
import { moveraCreditOn } from "./moveraCredit";
import { TAXIMETER_LINE_HELP, TAXIMETER_LINE_TEXT, taximeterLineStored, withTaximeterLine } from "./taximeterLine";

/**
 * v0.18.209 (contract.json#moveraCredit.taximeter.setting; owner 2026-12-11, Sweden; Fable build order D): Payouts › Movera
 * discount credit › "Taximeter line (full fare as fixed price)", next to the credit switch, for the country picked at the
 * top (its Standard country rules). Default OFF; it can be turned on only with the Movera credit ON (disabled otherwise,
 * and the server refuses it: 400 taximeter_needs_credit). Rides accepted after the change follow it.
 */
export function LiveTaximeterLine({ http, docKey, countryName, draft, editable, onSaved }: { http: ConfigHttp; docKey: string; countryName: string; draft: Draft; editable: boolean; onSaved: () => unknown }) {
  const creditOn = moveraCreditOn(draft.document);
  const on = taximeterLineStored(draft.document);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const next = !on;

  async function save() {
    if (busy) return;
    const change = withTaximeterLine(draft.document, next);
    if ("problem" in change) {
      setFailure(tr("Turn the Movera discount credit on first."));
      return;
    }
    setBusy(true);
    setFailure("");
    try {
      await savePublish(http, "country_rules", docKey, draft, change.doc);
      setAsking(false);
      setNotice(next ? tr("Taximeter line is ON in {0}.", [countryName]) : tr("Taximeter line is OFF in {0}.", [countryName]));
      await onSaved();
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mc-taximeter" data-testid="live-taximeter-line">
      <label className="mc-switch">
        <input type="checkbox" role="switch" aria-label={trx(TAXIMETER_LINE_TEXT)} data-testid="taximeter-line-switch" checked={on && creditOn} disabled={!editable || busy || (!creditOn && !on)} onChange={() => { setNotice(""); setFailure(""); setAsking(true); }} />
        {trx(TAXIMETER_LINE_TEXT)}: {on && creditOn ? tr("ON") : tr("OFF")}
        <SettingInfo id="money.moveraCredit.taximeterLine.enabled" label={trx(TAXIMETER_LINE_TEXT)} />
      </label>
      <p className="op-help" data-testid="taximeter-line-help">{trx(TAXIMETER_LINE_HELP)}</p>
      {!creditOn ? <p className="mc-note" data-testid="taximeter-line-needs-credit">{tr("Turn the Movera discount credit on first.")}</p> : null}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {asking ? (
        <Modal open title={next ? tr("Turn on the taximeter line?") : tr("Turn off the taximeter line?")} onClose={() => setAsking(false)}>
          <div className="live-form" data-testid="taximeter-line-dialog">
            <p>{next ? tr("Drivers in {0} key the full fare in the taximeter as a fixed price before the trip and split the payment: what the rider pays in the car, plus the Movera part as invoice/credit Movera. They never use the taximeter's discount button.", [countryName]) : tr("Drivers in {0} no longer see the taximeter lines; the Movera promotion itself is unchanged.", [countryName])}</p>
            <ConfirmInfo
              what={next ? tr("The taximeter line is turned on in {0}.", [countryName]) : tr("The taximeter line is turned off in {0}.", [countryName])}
              change={tr("Taximeter line: {0} → {1}", [on ? tr("ON") : tr("OFF"), next ? tr("ON") : tr("OFF")])}
              where={tr("Only {0}: the country's Standard. No other country changes.", [countryName])}
              who={tr("Drivers of {0} on pay-in-car rides with a Movera promotion.", [countryName])}
              when={tr("From the next ride a driver accepts: a ride keeps the setting it had at accept.")}
              money={tr("No money changes: the same amounts, shown as the taximeter's fixed price and its split.")}
              undo={tr("Turn the switch back.")}
              command="admin.config.publish"
            />
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setAsking(false)}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.config.publish" disabled={busy} onClick={() => void save()}>{busy ? tr("Saving.") : next ? tr("Turn on") : tr("Turn off")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
