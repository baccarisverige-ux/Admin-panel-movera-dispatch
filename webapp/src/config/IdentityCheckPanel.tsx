import { useEffect, useState } from "react";
import { tr, trx } from "../i18n";
import { ApiError } from "../api/httpClient";
import { errorText } from "../live/format";
import { failureKind, readSettings, saveSetting, settingFor, switchState, type IdentitySetting } from "../live/identityCheck";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { useMarketScope } from "../markets/useMarketScope";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { SettingInfo } from "../ui/SettingInfo";

/**
 * Job 33 "Verify your identity" (server note identity-check.md): Settings › "Virtual session (identity check)" of the
 * country picked in the top bar. OFF by default. Without an identity provider on the server it cannot be turned on, and
 * the panel says why; it can always be turned off. The server decides (409 identity_provider_missing). Live server only.
 */
const saveError = (error: unknown) => (error instanceof ApiError && error.reason === "identity_provider_missing" ? tr("No identity provider is connected to the server, so the identity check cannot be turned on.") : errorText(error));

export default function IdentityCheckPanel({ editable }: { editable: boolean }) {
  const live = useLiveSessionMaybe();
  const { market } = useMarketScope();
  const country = market.id;
  const name = trx(market.name);
  const [items, setItems] = useState<IdentitySetting[] | null>(null);
  const [older, setOlder] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [asking, setAsking] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNotice("");
    setFailure("");
    setAsking(null);
    setItems(null);
    setOlder(false);
    if (!live) return;
    let alive = true;
    readSettings(live.client)
      .then((found) => { if (alive) setItems(found); })
      .catch((error) => {
        if (!alive) return;
        if (failureKind(error) === "older_server") setOlder(true);
        else setFailure(errorText(error));
      });
    return () => { alive = false; };
  }, [live, country]);

  const setting = items ? settingFor(items, country) : null;
  const state = setting ? switchState(setting) : null;

  async function save(enabled: boolean) {
    if (!live || busy) return;
    setBusy(true);
    setFailure("");
    try {
      const fresh = await saveSetting(live.client, country, enabled);
      setItems((list) => (list ?? []).map((item) => (item.country === fresh.country ? fresh : item)));
      setAsking(null);
      setNotice(fresh.enabled ? tr("The identity check is on in {0}.", [name]) : tr("The identity check is off in {0}.", [name]));
    } catch (error) {
      setFailure(saveError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="panel" id="identity-check" data-testid="identity-check">
      <h3>{tr("Virtual session (identity check) · {0}", [name])}</h3>
      <p className="dx-calm">{tr("A new driver scans their face live in the driver app. The scan never approves anyone: a person at Movera looks at every driver and decides.")}</p>
      {!live ? (
        <p className="dx-calm">{tr("Only on the live server.")}</p>
      ) : older ? (
        <p className="dx-calm" role="note" data-testid="identity-check-older">{tr("This server does not have the identity check yet. Nothing is on.")}</p>
      ) : !items ? (
        failure ? <p role="alert" className="pl-warn">{failure}</p> : <p className="dx-calm">{tr("Loading…")}</p>
      ) : !setting || !state ? (
        <p className="dx-calm" role="note">{tr("The server has no identity check setting for {0}.", [name])}</p>
      ) : (
        <>
          <label className="mc-switch">
            {/* info-at: settings.identityCheck.enabled (after the label) */}
            <input
              type="checkbox"
              role="switch"
              aria-label={tr("Virtual session (identity check)")}
              aria-describedby={state.note ? "identity-check-why" : undefined}
              checked={setting.enabled}
              disabled={!editable || busy || !state.canSwitch}
              onChange={(event) => { setNotice(""); setFailure(""); setAsking(event.target.checked); }}
            />{" "}
            <span>{tr("Virtual session (identity check)")} · <strong>{setting.enabled ? tr("ON") : tr("OFF")}</strong></span>
            <SettingInfo id="settings.identityCheck.enabled" label={tr("Virtual session (identity check)")} />
          </label>
          {state.note ? (
            <p className="fd-banner amber" id="identity-check-why" data-testid="identity-check-why">
              {state.note === "no_provider"
                ? tr("It cannot be turned on yet: no identity provider is connected to the server. Drivers see today's page.")
                : tr("It is on, but no identity provider is connected to the server: no scan runs and drivers see today's page.")}
            </p>
          ) : null}
          {notice ? <p role="status">{notice}</p> : null}
          {failure && asking === null ? <p role="alert" className="pl-warn">{failure}</p> : null}
          {editable ? null : <p className="dx-calm">{tr("Only admins who publish settings can change these.")}</p>}
        </>
      )}
      {asking !== null && setting ? (
        <Modal open title={asking ? tr("Turn on the identity check in {0}?", [name]) : tr("Turn off the identity check in {0}?", [name])} onClose={() => setAsking(null)}>
          <div className="live-form" data-testid="identity-check-dialog">
            <p>{asking
              ? tr("Turn it on only after the driver app that can scan is out. New drivers then scan their face, and each scan waits in \"Identity checks to look at\" until a person decides.")
              : tr("New drivers see today's page again. Checks that already wait leave the list; decide them on each driver's documents.")}</p>
            <ConfirmInfo
              what={asking ? tr("The live face scan is turned on for new drivers.") : tr("The live face scan is turned off for new drivers.")}
              change={`${tr("Virtual session (identity check)")}: ${setting.enabled ? tr("ON") : tr("OFF")} → ${asking ? tr("ON") : tr("OFF")}`}
              where={tr("Only {0}. No other country changes.", [name])}
              who={tr("Drivers in {0} whose virtual session is not approved yet, and the admins who approve papers.", [name])}
              when={tr("At once: it is saved when you confirm and applies from then on.")}
              money={tr("No money moves for drivers or riders. What the provider charges Movera for a scan is not shown here.")}
              undo={tr("Use the same switch again. A driver already approved stays approved.")}
              command="admin.server.identityCheck"
            />
            {failure ? <p className="state-line live-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setAsking(null)}>{tr("Cancel")}</button>
              <button type="button" className="primary-btn" data-command="admin.server.identityCheck" disabled={busy} onClick={() => void save(asking)}>{busy ? tr("Saving.") : asking ? tr("Turn on") : tr("Turn off")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </article>
  );
}
