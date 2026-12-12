import { useEffect, useState } from "react";
import { currentLanguage, formatNumber, tr, trx } from "../../i18n";
import { formatCurrencyMoney, type Market } from "../../markets/markets.ts";
import { promotionRefusalText, readPromotionResults, type Promotion, type PromotionResults, type PromotionsHttp } from "../../api/promotions.ts";
import { nameOf, resultTiles, statusLabelOf } from "./promotionWire.ts";

/**
 * Results of one promotion (GET /admin/promotions/{id}/results): rides with a discount, riders, discount given to
 * riders, credit paid to drivers and budget left; then held money, riders reached and waiting, and the Home designs.
 * Every number is the server's.
 */
export function PromotionResultsView({ http, promotion, onClose }: { http: PromotionsHttp; promotion: Promotion; onClose: () => void }) {
  const [results, setResults] = useState<PromotionResults | null>(null);
  const [failure, setFailure] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    setFailure("");
    readPromotionResults(http, promotion.promotionId)
      .then((r) => alive && setResults(r))
      .catch((error) => alive && setFailure(promotionRefusalText(error)));
    return () => { alive = false; };
  }, [http, promotion.promotionId, round]);
  const money = (minor: number) => formatCurrencyMoney(minor, promotion.currency as Market["currency"]);
  return (
    <section className="pf-card" data-testid="promotion-results">
      <h2>{tr("Results: {0}", [nameOf(promotion.names, currentLanguage())])}</h2>
      {failure ? (
        <p className="pf-error" role="alert">{failure} <button data-command="admin.promo.view" type="button" className="pf-link" onClick={() => setRound((n) => n + 1)}>{tr("Try again")}</button></p>
      ) : !results ? <p role="status">{tr("Loading…")}</p> : (
        <>
          <p className="pf-note">{tr("Status: {0}", [trx(statusLabelOf(results))])} · {promotion.startsLocal.slice(0, 10)} – {promotion.endsLocal.slice(0, 10)}</p>
          <div className="pm-tiles">
            {resultTiles(results).map((tile) => (
              <div key={tile.label} className="pm-tile" data-tile={tile.label}>
                <span className="pf-hint">{trx(tile.label)}</span>
                <b>{tile.money ? money(tile.value) : formatNumber(tile.value)}</b>
              </div>
            ))}
          </div>
          <div className="pf-scroll"><table className="pf-review">
            <thead><tr><th>{tr("Item")}</th><th>{tr("Value")}</th></tr></thead>
            <tbody>
              <tr><td>{tr("Total budget")}</td><td>{money(results.budget.amountMinor)}</td></tr>
              <tr><td>{tr("Held for rides not finished yet")}</td><td>{money(results.held.amountMinor)}</td></tr>
              <tr><td>{tr("Riders reached")}</td><td>{formatNumber(results.ridersReached)}</td></tr>
              <tr><td>{tr("Riders waiting for a place")}</td><td>{formatNumber(results.ridersWaiting)}</td></tr>
              {results.designs.map((d, index) => (
                <tr key={d.designId}><td>{tr("Design {0}", [index + 1])}{d.enabled ? "" : ` · ${tr("Off")}`}</td><td>{tr("{0} views · {1} taps", [formatNumber(d.views), formatNumber(d.taps)])}</td></tr>
              ))}
            </tbody>
          </table></div>
          <p className="pf-hint">{tr("Discount given is what riders got off. Credit paid is what Movera paid drivers for those rides, with reversals taken off.")}</p>
        </>
      )}
      <div className="pf-actions"><button data-command="admin.promo.view" type="button" className="pf-button" onClick={onClose}>{tr("Back to the list")}</button></div>
    </section>
  );
}
