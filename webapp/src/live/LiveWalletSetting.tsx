import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { SettingInfo } from "../ui/SettingInfo";
import { useLiveSession } from "./LiveSessionContext";
import { readDraft, savePublish, standardKey, type ConfigHttp } from "./configDocs";
import { errorText } from "./format";
import { walletEnabledOn, withWalletEnabled } from "./riderWallet";
import { ErrorLine } from "./ui";

/**
 * Riders › Rider wallet (Rules plan/WALLET-STEPS-S2.md a3; contract 0.18.214 draft): ONE setting, money.wallet.enabled,
 * of the country picked in the admin's top country selector (owner rule 2026-12-09: a setting never lists countries
 * inside it). Stored in that country's Standard country rules (CountryRules.wallet.enabled, default OFF in every
 * country). ON: the rider's Movera balance is used first on a pay-in-car ride and the rest is paid in the car; the
 * wallet is never a payment method and there is no top-up (Rule D). OFF = today.
 */
export function LiveWalletSetting({ country, countryName }: { country: string; countryName: string }) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const http: ConfigHttp = { json: (path) => client.json(path), put: (path, body) => client.put(path, body), post: (path, body) => client.post(path, body), del: (path) => client.del(path) } as ConfigHttp;
  const key = standardKey(country);
  const draft = useQuery({ queryKey: ["live", "wallet-setting", key], queryFn: () => readDraft(http, "country_rules", key) });
  const on = walletEnabledOn(draft.data?.document);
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
      await savePublish(http, "country_rules", key, draft.data, withWalletEnabled(draft.data.document, next), "Rider wallet setting");
      setAsking(false);
      setNotice(next ? tr("The rider wallet is ON in {0}.", [countryName]) : tr("The rider wallet is OFF in {0}.", [countryName]));
      await queryClient.invalidateQueries({ queryKey: ["live", "wallet-setting", key] });
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel fn-panel" aria-label={tr("Rider wallet")} data-testid="live-wallet-setting">
      <h3>{tr("Rider wallet · {0}", [countryName])}</h3>
      {draft.isLoading ? <p className="state-line">{tr("Loading.")}</p> : draft.error ? <ErrorLine error={draft.error} onRetry={() => void draft.refetch()} /> : !draft.data ? (
        <p className="state-line">{tr("This country has no published Standard yet.")}</p>
      ) : (
        <>
          <label className="field-check">
            <input type="checkbox" role="switch" aria-label={tr("Rider wallet")} data-testid="wallet-setting-switch" checked={on} disabled={!editable || busy} onChange={() => { setNotice(""); setFailure(""); setAsking(true); }} />
            {on ? tr("On") : tr("Off")}
            <SettingInfo id="money.wallet.enabled" label={tr("Rider wallet")} />
          </label>
          <p className="op-help">{tr("The wallet is a Movera balance, not a way to pay: it is used first on a pay-in-car ride and the rest is paid in the car. Riders cannot top it up.")}</p>
        </>
      )}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {asking && draft.data ? (
        <Modal open title={next ? tr("Turn on the rider wallet?") : tr("Turn off the rider wallet?")} onClose={() => setAsking(false)}>
          <div className="live-form" data-testid="wallet-setting-dialog">
            <p>{next ? tr("Riders in {0} see their Movera balance, and it is used first on rides paid in the car.", [countryName]) : tr("Riders in {0} no longer see the wallet; rides paid in the car are paid in full in the car.", [countryName])}</p>
            <ConfirmInfo
              what={next ? tr("The rider wallet is turned on in {0}.", [countryName]) : tr("The rider wallet is turned off in {0}.", [countryName])}
              change={tr("Rider wallet: {0} → {1}", [on ? tr("On") : tr("Off"), next ? tr("On") : tr("Off")])}
              where={tr("Only {0} (its country Standard); no other country changes.", [countryName])}
              who={tr("Riders of {0} and their drivers on rides paid in the car.", [countryName])}
              when={tr("From the next ride that starts.")}
              money={tr("ON: the balance (refunds, money added by Movera, vouchers) lowers what the rider pays in the car; the driver still earns the full price. OFF: balances are kept, nothing is used.")}
              undo={tr("Turn the switch back. Balances are never changed by the switch.")}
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
