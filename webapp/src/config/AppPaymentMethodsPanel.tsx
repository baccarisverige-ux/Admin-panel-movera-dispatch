import { useEffect, useState } from "react";
import { tr, trx } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { readPublished, savePublish, standardKey, type Draft } from "../live/configDocs";
import { useMarketScope } from "../markets/useMarketScope";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { SettingInfo } from "../ui/SettingInfo";
import { APP_METHODS, APP_METHOD_LABEL, APPROVE_WAIT, appMethodRefusalText, appStatusOf, appSwitchesOf, approveWaitOf, lockOf, waitAsMinutes, waitProblem, withAppPaymentMethods, type AppMethod, type Lock } from "./appPaymentMethods";
import { errorText } from "../live/format";

/**
 * Settings › Pay in the app (v0.18.229 P2 step K3, contract.json#appPaymentMethods; owner order 2026-12-16): Klarna,
 * Revolut Pay and Link for the country chosen in the top bar, stored in that country's Standard country rules. Each
 * switch is OFF by default and locked with its true reason (appPaymentMethodsStatus): not offered by the payment company
 * in this country, or "Not ready: the payment test for this method has not been done". In v0.18.229 every switch is
 * locked. Turning one on asks first, with the plain facts of that method. The approval wait (seconds, 30-600, default
 * 120) is editable even while the methods are locked. Demo build: the same rules, kept in memory.
 */
type Doc = Record<string, unknown>;
type Read = Draft & { appPaymentMethodsStatus?: unknown };

/** The demo build's country documents (no server): kept for the page's life. */
const demoDocs = new Map<string, Doc>();

/** The plain facts the admin confirms before a method goes on (contract.json#appPaymentMethods support and rideRules). */
function factsOf(method: AppMethod): string {
  if (method === "klarna") return tr("Klarna: the rider approves the payment in the Klarna app. The amount is held up to 28 days. Sweden (SEK) and France (EUR). Never for business rides. A higher price after a route change needs a new approval in Klarna. Not approved in time: the rider's saved card pays. No saved card: the route is not changed.");
  if (method === "revolut_pay") return tr("Revolut Pay: the rider approves the payment in the Revolut app. France only (EUR). The amount is held up to 7 days, so booked rides at most 5 days ahead. A higher price after a route change needs a new approval in Revolut. Not approved in time: the rider's saved card pays. No saved card: the route is not changed.");
  return tr("Link: the rider pays with the card saved in Stripe's Link, without another app. Sweden (SEK) and France (EUR). Its ride rules are set after the payment test.");
}

function lockText(lock: Lock, country: string): string | null {
  if (lock === "not_supported") return tr("Not offered in {0}: the payment company does not offer this method here.", [country]);
  if (lock === "not_ready") return tr("Not ready: the payment test for this method has not been done.");
  return null;
}

export default function AppPaymentMethodsPanel({ editable }: { editable: boolean }) {
  const live = useLiveSessionMaybe();
  const { market } = useMarketScope();
  const country = market.id;
  const name = trx(market.name);
  const [read, setRead] = useState<Read | null | undefined>(undefined);
  const [demo, setDemo] = useState<Doc>(() => demoDocs.get(country) ?? {});
  const [asking, setAsking] = useState<{ method: AppMethod; on: boolean } | null>(null);
  const [wait, setWait] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");

  const doc: Doc | undefined = live ? (read?.document as Doc | undefined) : demo;
  const status = appStatusOf(live ? read?.appPaymentMethodsStatus : undefined, country);
  const switches = appSwitchesOf(doc);
  const savedWait = approveWaitOf(doc);

  useEffect(() => {
    let alive = true;
    setNotice("");
    setFailure("");
    setAsking(null);
    if (!live) {
      const found = demoDocs.get(country) ?? {};
      setDemo(found);
      setWait(String(approveWaitOf(found)));
      return;
    }
    setRead(undefined);
    readPublished(live.client, "country_rules", standardKey(country))
      .then((found) => {
        if (!alive) return;
        setRead(found as Read | null);
        setWait(String(approveWaitOf(found?.document)));
      })
      .catch(() => alive && setFailure(tr("Could not read the settings of this country. Try again.")));
    return () => {
      alive = false;
    };
  }, [live, country]);

  const ready = live ? read !== undefined && read !== null : true;
  const waitIssue = waitProblem(wait);
  const waitDirty = waitIssue === null && Number(wait) !== savedWait;

  async function save(change: Parameters<typeof withAppPaymentMethods>[1], done: string) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    setNotice("");
    try {
      if (live) {
        if (!read) return;
        await savePublish(live.client, "country_rules", standardKey(country), read, withAppPaymentMethods(read.document as Doc, change));
        const fresh = (await readPublished(live.client, "country_rules", standardKey(country))) as Read | null;
        setRead(fresh);
        setWait(String(approveWaitOf(fresh?.document)));
      } else {
        const next = withAppPaymentMethods(demo, change);
        demoDocs.set(country, next);
        setDemo(next);
      }
      setAsking(null);
      setNotice(done);
    } catch (error) {
      const ours = appMethodRefusalText(error);
      setFailure(ours ? trx(ours) : errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="panel" id="pay-in-app" data-testid="pay-in-app">
      <h3>{tr("Pay in the app · {0}", [name])}</h3>
      <p className="dx-calm">{tr("Klarna, Revolut Pay and Link: one switch each for the country chosen at the top, Off by default. A switch can be turned on only where the payment company offers the method and Movera's payment test of it is done. Pay in car and card are not changed here.")}</p>
      {live && read === undefined && !failure ? <p className="dx-calm">{tr("Loading…")}</p> : live && read === null ? (
        <p className="dx-calm">{tr("This country has no published Standard yet.")}</p>
      ) : (
        <>
          <ul className="cx-lines" aria-label={tr("Pay in the app")}>
            {APP_METHODS.map((method) => {
              const lock = lockOf(status[method]);
              const on = switches[method];
              const why = lockText(lock, name);
              return (
                <li key={method} data-testid={`pay-in-app-${method}`}>
                  <label>
                    {/* info-at: settings.payInApp.switch (after the label) */}
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={tr("{0} in {1}", [APP_METHOD_LABEL[method], name])}
                      aria-describedby={why ? `pay-in-app-lock-${method}` : undefined}
                      checked={on}
                      disabled={!editable || !ready || busy || (!on && lock !== null)}
                      onChange={(event) => { setNotice(""); setFailure(""); setAsking({ method, on: event.target.checked }); }}
                    />{" "}
                    <b>{APP_METHOD_LABEL[method]}</b> · {on ? tr("On") : tr("Off")}
                  </label>
                  <SettingInfo id="settings.payInApp.switch" label={APP_METHOD_LABEL[method]} />
                  {why ? <small className="dx-note" id={`pay-in-app-lock-${method}`} data-testid={`pay-in-app-lock-${method}`}>{why}</small> : null}
                </li>
              );
            })}
          </ul>
          <p className="dx-note" data-testid="pay-in-app-zone-note">{tr("When a method is ready and on, the rider app shows it only in zones where card payments are on, and only to apps new enough to use it.")}</p>
          <div className="live-form" data-testid="pay-in-app-wait">
            <label htmlFor="pay-in-app-wait-input">
              {tr("Time to approve a higher price (seconds)")}
            </label>
            <SettingInfo id="settings.payInApp.approveWait" label={tr("Time to approve a higher price (seconds)")} />
            <input
              id="pay-in-app-wait-input"
              data-testid="pay-in-app-wait-input"
              type="number"
              inputMode="numeric"
              min={APPROVE_WAIT.min}
              max={APPROVE_WAIT.max}
              step={1}
              value={wait}
              aria-invalid={waitIssue !== null}
              disabled={!editable || !ready || busy}
              onChange={(event) => { setNotice(""); setFailure(""); setWait(event.target.value); }}
            />{" "}
            <span className="dx-calm" data-testid="pay-in-app-wait-minutes">{waitIssue === null ? `= ${waitAsMinutes(Number(wait))}` : null}</span>
            <small className="dx-note">{tr("If a route change raises the price of a Klarna or Revolut Pay ride, the rider has this long to approve it in that app. Not approved in time: the rider's saved card pays. No saved card: the route is not changed. Default 120 seconds (2 minutes); 30 seconds to 10 minutes. It can be set before the methods are ready.")}</small>
            {waitIssue !== null ? <p className="pl-warn" role="alert" data-testid="pay-in-app-wait-problem">{trx(waitIssue)}</p> : null}
            <div className="actions">
              <button
                type="button"
                data-command="admin.config.publish"
                className="dash-btn publish"
                disabled={!editable || !ready || busy || !waitDirty}
                onClick={() => void save({ approveWaitSeconds: Number(wait) }, tr("Saved: {0} seconds to approve in {1}.", [Number(wait), name]))}
              >{tr("Save the time to approve")}</button>
            </div>
          </div>
        </>
      )}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {failure && asking === null ? <p className="pf-error" role="alert" data-testid="pay-in-app-failure">{failure}</p> : null}
      {asking !== null ? (
        <Modal open title={asking.on ? tr("Turn on {0} in {1}?", [APP_METHOD_LABEL[asking.method], name]) : tr("Turn off {0} in {1}?", [APP_METHOD_LABEL[asking.method], name])} onClose={() => setAsking(null)}>
          <div className="live-form" data-testid="pay-in-app-dialog">
            <p data-testid="pay-in-app-facts">{factsOf(asking.method)}</p>
            <ConfirmInfo
              what={asking.on ? tr("Riders in {0} can choose {1} in the rider app.", [name, APP_METHOD_LABEL[asking.method]]) : tr("Riders in {0} no longer see {1}. Rides already paid with it are not changed.", [name, APP_METHOD_LABEL[asking.method]])}
              where={tr("Only {0}. No other country changes.", [name])}
              who={tr("Riders in {0} with a rider app new enough to show it, in zones where card payments are on.", [name])}
              when={tr("At once, for rides booked from now on.")}
              money={tr("The rider pays through the payment company; the driver collects nothing in the car.")}
              undo={tr("Turn the switch back.")}
              command="admin.config.publish"
            />
            {failure ? <p className="pf-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setAsking(null)}>{tr("Cancel")}</button>
              <button
                type="button"
                data-command="admin.config.publish"
                className="primary-btn"
                disabled={busy}
                onClick={() => void save({ switches: { [asking.method]: asking.on } }, asking.on ? tr("{0} is on in {1}.", [APP_METHOD_LABEL[asking.method], name]) : tr("{0} is off in {1}.", [APP_METHOD_LABEL[asking.method], name]))}
              >{busy ? tr("Saving.") : asking.on ? tr("Turn on") : tr("Turn off")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </article>
  );
}
