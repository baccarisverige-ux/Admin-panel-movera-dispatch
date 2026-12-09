import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { SettingInfo } from "../ui/SettingInfo";
import { useLiveSession } from "./LiveSessionContext";
import { readDraft, savePublish, standardKey, type ConfigHttp } from "./configDocs";
import { errorText } from "./format";
import { moveraCreditOn, withMoveraCredit } from "./moveraCredit";
import { ErrorLine } from "./ui";

/**
 * v0.18.209 (contract.json#moveraCredit.switch; Lane B job 1 step A-3): Payouts › Movera discount credit. ONE setting,
 * money.moveraCredit.enabled, of the country picked in the admin's top country selector (owner rule 2026-12-09: a
 * setting never lists countries inside it). Stored in that country's Standard country rules (CountryRules.moveraCredit,
 * default OFF in every country). It turns ON/OFF only Movera's credit for its discounts: pay in the car always works.
 * Stays OFF in a country until the accountant has answered there (taximeter amount, VAT on a Movera-paid discount).
 */
export function LiveMoveraCredit({ country, countryName }: { country: string; countryName: string }) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const http: ConfigHttp = { json: (path) => client.json(path), put: (path, body) => client.put(path, body), post: (path, body) => client.post(path, body), del: (path) => client.del(path) } as ConfigHttp;
  const key = standardKey(country);
  const draft = useQuery({ queryKey: ["live", "movera-credit", key], queryFn: () => readDraft(http, "country_rules", key) });
  const on = moveraCreditOn(draft.data?.document);
  const editable = can("settings.publish") && can("settings.edit");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const next = !on;

  async function save() {
    if (busy || !draft.data) return;
    setBusy(true);
    setFailure("");
    try {
      await savePublish(http, "country_rules", key, draft.data, withMoveraCredit(draft.data.document, next));
      setAsking(false);
      setNotice(next ? tr("Movera discount credit is ON in {0}.", [countryName]) : tr("Movera discount credit is OFF in {0}.", [countryName]));
      await queryClient.invalidateQueries({ queryKey: ["live", "movera-credit", key] });
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel fn-panel" aria-label={tr("Movera discount credit")} data-testid="live-movera-credit">
      <h3>{tr("Movera discount credit · {0}", [countryName])}</h3>
      {draft.isLoading ? <p className="state-line">{tr("Loading.")}</p> : draft.error ? <ErrorLine error={draft.error} onRetry={() => void draft.refetch()} /> : !draft.data ? (
        <p className="state-line">{tr("This country has no published Standard yet.")}</p>
      ) : (
        <>
          <label className="mc-switch">
            <input type="checkbox" role="switch" aria-label={tr("Movera discount credit")} data-testid="movera-credit-switch" checked={on} disabled={!editable || busy} onChange={() => { setNotice(""); setAsking(true); }} />
            {on ? tr("ON") : tr("OFF")}
            <SettingInfo id="money.moveraCredit.enabled" label={tr("Movera discount credit")} />
          </label>
          <p className="mc-note" data-testid="movera-credit-pay-in-car">{tr("Pay in car always works, whatever this switch says.")}</p>
          <p className="op-help">{tr("Waits for the accountant: keep it OFF in a country until the accountant has answered there.")}</p>
        </>
      )}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {asking && draft.data ? (
        <Modal open title={next ? tr("Turn on Movera discount credit?") : tr("Turn off Movera discount credit?")} onClose={() => setAsking(false)}>
          <div className="live-form" data-testid="movera-credit-dialog">
            <p>{next ? tr("When Movera pays a rider's discount on a pay-in-car ride in {0}, the rider pays less in the car and Movera credits the driver the discount.", [countryName]) : tr("Rides in {0} that start from now on get no Movera credit; the rider pays and the driver collects the full price.", [countryName])}</p>
            <ConfirmInfo
              what={next ? tr("Movera's credit for its discounts is turned on in {0}. Each pay-in-car ride with a discount paid by Movera gets one credit to the driver, the size of the discount.", [countryName]) : tr("Movera's credit for its discounts is turned off in {0}. Pay in the car keeps working with the full price.", [countryName])}
              change={tr("Movera discount credit: {0} → {1}", [on ? tr("ON") : tr("OFF"), next ? tr("ON") : tr("OFF")])}
              where={tr("Only {0}: the country's Standard. No other country changes.", [countryName])}
              who={tr("Drivers and riders of {0} on pay-in-car rides with a discount paid by Movera. Admins see the credit in Payouts and Reports.", [countryName])}
              when={tr("From the next ride that starts: a ride keeps the credit fixed when it started.")}
              money={tr("ON: the driver earns the full price; Movera pays the discount as a credit that lowers what the driver owes, or is paid out in the weekly payout. OFF: no credit, the rider pays the full price.")}
              undo={tr("Turn the switch back. Credits already written stay (past entries never change).")}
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
    </section>
  );
}
