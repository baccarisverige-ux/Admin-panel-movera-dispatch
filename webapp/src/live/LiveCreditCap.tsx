import { useEffect, useState } from "react";
import { tr } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { SettingInfo } from "../ui/SettingInfo";
import { savePublish, type ConfigHttp, type Draft } from "./configDocs";
import { errorText, liveMoney } from "./format";
import { PAIR_TRIPS, creditCapDefault, creditCapOf, creditCapRange, limitsCheck, limitsFormOf, pairTripsOf, withCreditLimits, type CapProblem } from "./moveraCredit";

/**
 * v0.18.209 (contract.json#moveraCredit.weeklyCap and .pairs; owner D6, confirmed 2026-12-11): Payouts › Movera discount
 * credit › Weekly limit. Two settings of the country picked at the top (its Standard country rules, beside the switch):
 * money.moveraCredit.weeklyCapPerDriver — the most Movera pays for one driver's trips in one payout week (no limit, or an
 * amount in the country's currency from 0 to the contract's maximum) — and money.moveraCredit.pairTripsPerWeek. The
 * defaults and ranges are the contract's. A value the contract refuses is refused here, before anything is sent; the
 * server's own refusal (400 invalid_credit_cap) is shown as it is. Saving asks first and writes only what was edited.
 */
export function LiveCreditCap({ http, docKey, country, countryName, draft, editable, onSaved }: { http: ConfigHttp; docKey: string; country: string; countryName: string; draft: Draft; editable: boolean; onSaved: () => Promise<unknown> }) {
  const doc = draft.document;
  const stored = limitsFormOf(doc, country);
  const storedKey = JSON.stringify(stored);
  const [form, setForm] = useState(stored);
  useEffect(() => setForm(JSON.parse(storedKey) as typeof stored), [storedKey]);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const check = limitsCheck(doc, country, form);
  const range = creditCapRange(country);
  const standard = creditCapDefault(country);
  const currency = standard?.currency ?? "";
  const money = (amountMinor: number) => liveMoney({ amountMinor, currency });
  const capText = (cap: { amountMinor: number; currency: string } | null) => (cap ? liveMoney(cap) : tr("No weekly limit"));
  const problemText = (problem: CapProblem): string => {
    if (problem === "wrong_currency") return tr("The weekly limit must be in the country's currency ({0}).", [currency]);
    if (problem === "out_of_range" && range) return tr("The weekly limit must be from {0} to {1}.", [money(range.minMinor), money(range.maxMinor)]);
    if (problem === "country_not_listed") return tr("This country has no weekly limit in the contract yet.");
    return tr("Type an amount like 1000 or 99.50.");
  };
  const before = capText(creditCapOf(doc, country));
  const after = check.change.weeklyCapPerDriver !== undefined ? capText(check.change.weeklyCapPerDriver) : before;
  const pairsBefore = pairTripsOf(doc);
  const pairsAfter = check.change.pairTripsPerWeek ?? pairsBefore;

  async function save() {
    if (busy || !check.ok || !check.changed) return;
    setBusy(true);
    setFailure("");
    try {
      await savePublish(http, "country_rules", docKey, draft, withCreditLimits(doc, check.change));
      setAsking(false);
      setNotice(tr("Weekly limit saved for {0}.", [countryName]));
      await onSaved();
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mc-cap" data-testid="movera-credit-cap">
      <h4>{tr("Weekly limit per driver")}</h4>
      <div className="field-grid">
        <label>{tr("Most Movera pays for one driver's trips per week ({0})", [currency])}<SettingInfo id="money.moveraCredit.weeklyCapPerDriver" label={tr("Weekly limit per driver")} />
          <input type="text" inputMode="decimal" aria-label={tr("Weekly limit per driver")} data-testid="movera-credit-cap-amount" value={form.capText} disabled={!editable || busy || form.noCap} aria-invalid={check.capProblem !== null} onChange={(event) => { setNotice(""); setForm({ ...form, capText: event.target.value }); }} />
        </label>
        <label className="mc-switch">{/* info-at: money.moveraCredit.weeklyCapPerDriver */}
          <input type="checkbox" aria-label={tr("No weekly limit")} data-testid="movera-credit-cap-none" checked={form.noCap} disabled={!editable || busy || !standard} onChange={(event) => { setNotice(""); setForm({ ...form, noCap: event.target.checked }); }} />
          {tr("No weekly limit")}
        </label>
        <label>{tr("Trips together in one week that make a pair")}<SettingInfo id="money.moveraCredit.pairTripsPerWeek" label={tr("Trips together in one week that make a pair")} />
          <input type="number" min={PAIR_TRIPS.min} max={PAIR_TRIPS.max} step={1} aria-label={tr("Trips together in one week that make a pair")} data-testid="movera-credit-pair-trips" value={form.pairText} disabled={!editable || busy} aria-invalid={check.pairProblem !== null} onChange={(event) => { setNotice(""); setForm({ ...form, pairText: event.target.value }); }} />
        </label>
      </div>
      {check.capProblem ? <p className="state-line live-error" role="alert" data-testid="movera-credit-cap-problem">{problemText(check.capProblem)}</p> : null}
      {check.pairProblem ? <p className="state-line live-error" role="alert" data-testid="movera-credit-pair-problem">{tr("Type a whole number from {0} to {1}.", [PAIR_TRIPS.min, PAIR_TRIPS.max])}</p> : null}
      <p className="op-help" data-testid="movera-credit-cap-help">{tr("Over the limit, the Movera promotion on that trip is lowered and the rider pays the difference in the car. The driver never pays it.")}</p>
      <p className="op-help">{range && standard ? tr("0 = no Movera promotion at all. Allowed: {0} to {1}. Standard: {2}.", [money(range.minMinor), money(range.maxMinor), liveMoney(standard)]) : tr("This country has no weekly limit in the contract yet.")}</p>
      <button type="button" className="secondary-btn" data-command="admin.config.publish" data-testid="movera-credit-cap-save" disabled={!editable || busy || !check.ok || !check.changed} onClick={() => { setNotice(""); setFailure(""); setAsking(true); }}>{tr("Save weekly limit")}</button>
      {notice ? <p className="state-line" role="status" data-testid="movera-credit-cap-notice">{notice}</p> : null}
      {asking ? (
        <Modal open title={tr("Save the weekly limit?")} onClose={() => setAsking(false)}>
          <div className="live-form" data-testid="movera-credit-cap-dialog">
            <ConfirmInfo
              what={tr("The most Movera pays for one driver's trips in one payout week in {0}, and how many trips together in one week make a rider and a driver a pair in the report.", [countryName])}
              change={`${tr("Weekly limit per driver: {0} → {1}", [before, after])} · ${tr("Trips that make a pair: {0} → {1}", [pairsBefore, pairsAfter])}`}
              where={tr("Only {0}: the country's Standard. No other country changes.", [countryName])}
              who={tr("Drivers and riders of {0} on pay-in-car rides with a promotion paid by Movera. Admins see the pairs in Finance › Rider–driver pairs.", [countryName])}
              when={tr("From the next ride that starts. The week is the payout week, Monday to Monday, local time.")}
              money={tr("Over the limit, the Movera promotion on that trip is lowered and the rider pays the difference in the car. The driver never pays it.")}
              undo={tr("Type the old value and save again. Rides already started keep what was fixed at their start.")}
              command="admin.config.publish"
            />
            {failure ? <p className="state-line live-error" role="alert" data-testid="movera-credit-cap-failure">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setAsking(false)}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.config.publish" disabled={busy} onClick={() => void save()}>{busy ? tr("Saving.") : tr("Save")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
