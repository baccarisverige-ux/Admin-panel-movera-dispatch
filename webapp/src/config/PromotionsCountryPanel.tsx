import { useEffect, useState } from "react";
import { tr } from "../i18n";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { readPublished, savePublish, standardKey, type Draft } from "../live/configDocs";
import { useMarketScope } from "../markets/useMarketScope";
import { promotionRefusalText } from "../api/promotions";
import { promotionsDemo } from "../api/promotionsDemo";
import { ConfirmInfo } from "../ui/ConfirmInfo";
import { Modal } from "../ui/Modal";
import { PromotionsEnabledSetting } from "../riders/promotionForm/PromotionsEnabledSetting";
import { moveraCreditOnIn, promotionsEnabledIn, withPromotionsEnabled } from "../riders/promotionForm/countrySetting";
import "../riders/promotionForm/promotionForm.css";

/**
 * Settings › Promotions in this country (P5, D1: OFF at launch). ONE switch, promotions.enabled, of the country chosen
 * in the top bar, stored in that country's Standard country rules (the same document as moveraCredit.enabled). Default
 * OFF: with it off nothing changes for riders or drivers. The server refuses ON unless Movera discount credit is on in
 * the same country (reason promotions_need_movera_credit), because the discount is paid to the driver as Movera
 * credit on pay-in-car rides; the panel says so before the admin tries. Demo build: the same rules, kept in memory.
 */
export default function PromotionsCountryPanel({ editable }: { editable: boolean }) {
  const live = useLiveSessionMaybe();
  const { market } = useMarketScope();
  const country = market.id;
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  const [demo, setDemo] = useState(() => promotionsDemo().rulesOf(country));
  const [asking, setAsking] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let alive = true;
    setNotice("");
    setFailure("");
    setAsking(null);
    if (!live) { setDemo(promotionsDemo().rulesOf(country)); return; }
    setDraft(undefined);
    readPublished(live.client, "country_rules", standardKey(country)).then((found) => alive && setDraft(found)).catch((error) => alive && setFailure(promotionRefusalText(error)));
    return () => { alive = false; };
  }, [live, country]);

  const doc = live ? draft?.document : demo;
  const on = promotionsEnabledIn(doc);
  const creditOn = moveraCreditOnIn(doc);
  const ready = live ? draft !== undefined && draft !== null : true;
  const canEdit = editable && ready && !busy && (on || creditOn);

  async function save(next: boolean) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      if (live) {
        if (!draft) return;
        await savePublish(live.client, "country_rules", standardKey(country), draft, withPromotionsEnabled(draft.document, next));
        setDraft(await readPublished(live.client, "country_rules", standardKey(country)));
      } else setDemo(promotionsDemo().setPromotionsEnabled(country, next));
      setAsking(null);
      setNotice(next ? tr("Promotions are on in {0}.", [market.name]) : tr("Promotions are off in {0}.", [market.name]));
    } catch (error) {
      setFailure(promotionRefusalText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="panel" id="promotions-country" data-testid="promotions-country">
      <h3>{tr("Promotions in this country")}</h3>
      {live && draft === undefined && !failure ? <p className="dx-calm">{tr("Loading…")}</p> : live && draft === null ? (
        <p className="dx-calm">{tr("This country has no published Standard yet.")}</p>
      ) : (
        <PromotionsEnabledSetting market={market} on={on} canEdit={canEdit} onChange={(next) => { setNotice(""); setFailure(""); setAsking(next); }} />
      )}
      {!on && !creditOn && ready ? <p className="pf-note" role="note" data-testid="promotions-need-credit">{tr("Cannot be turned on yet: Movera discount credit is off in {0}. Turn that on first (Payouts). Promotions pay the discount to the driver as Movera credit.", [market.name])}</p> : null}
      {notice ? <p className="state-line" role="status">{notice}</p> : null}
      {failure && asking === null ? <p className="pf-error" role="alert">{failure}</p> : null}
      {asking !== null ? (
        <Modal open title={asking ? tr("Turn on promotions in {0}?", [market.name]) : tr("Turn off promotions in {0}?", [market.name])} onClose={() => setAsking(null)}>
          <div className="live-form" data-testid="promotions-country-dialog">
            <p>{asking ? tr("Riders in {0} can get the promotions that are running. Movera pays the discount; the driver earns the full price.", [market.name]) : tr("No rider in {0} sees or gets any promotion. Prices are the normal prices.", [market.name])}</p>
            <ConfirmInfo
              what={asking ? tr("Riders in {0} can get the promotions that are running. Movera pays the discount; the driver earns the full price.", [market.name]) : tr("No rider in {0} sees or gets any promotion. Prices are the normal prices.", [market.name])}
              where={tr("Only {0}. No other country changes.", [market.name])}
              who={tr("Riders and drivers in {0}. Admins see it in Riders › Promotions.", [market.name])}
              when={tr("At once, for rides priced from now on.")}
              money={tr("Movera pays the discount as credit to the driver, up to the budget. Riders pay in the car.")}
              undo={tr("Turn the switch back.")}
              command="admin.config.publish"
            />
            {failure ? <p className="pf-error" role="alert">{failure}</p> : null}
            <div className="actions">
              <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={() => setAsking(null)}>{tr("Cancel")}</button>
              <button type="button" data-command="admin.config.publish" className="primary-btn" disabled={busy} onClick={() => void save(asking)}>{busy ? tr("Saving.") : asking ? tr("Turn on") : tr("Turn off")}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </article>
  );
}
