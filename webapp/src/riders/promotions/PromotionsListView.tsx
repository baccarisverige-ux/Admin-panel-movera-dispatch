import { currentLanguage, tr, trx } from "../../i18n";
import { formatCurrencyMoney, type Market } from "../../markets/markets.ts";
import type { Promotion } from "../../api/promotions.ts";
import type { PromoRole } from "../promotionForm/roles.ts";
import { actionsOf, listRowOf, type ListAction } from "./promotionWire.ts";

/**
 * Riders › Promotions › Promotions: the list of the country chosen at the top, newest first. Name, status (a pause says
 * why), budget used of the budget, start and end day, and the actions the status and the admin's role allow.
 */
export function PromotionsListView({ promotions, role, onAction }: { promotions: readonly Promotion[]; role: PromoRole; onAction: (action: ListAction, promotion: Promotion) => void }) {
  if (promotions.length === 0) return <p className="pf-note" data-testid="promotions-empty">{tr("No promotions in this country yet.")}</p>;
  const money = (minor: number, currency: string) => formatCurrencyMoney(minor, currency as Market["currency"]);
  return (
    <div className="pf-scroll">
      <table className="pf-review pm-table" data-testid="promotions-list">
        <thead><tr><th>{tr("Name")}</th><th>{tr("Status")}</th><th>{tr("Budget used")}</th><th>{tr("Starts")}</th><th>{tr("Ends")}</th><th>{tr("Actions")}</th></tr></thead>
        <tbody>
          {promotions.map((p) => {
            const row = listRowOf(p, currentLanguage());
            const may = actionsOf(p, role);
            return (
              <tr key={row.id} data-promotion={row.id} data-status={p.status}>
                <td><b>{row.name}</b><br /><span className="pf-hint">{tr("{0}% off", [p.percentOff])}</span></td>
                <td><span className={`pm-status ${p.status}`}>{trx(row.status)}</span></td>
                <td>
                  {tr("{0} of {1}", [money(row.usedMinor, row.currency), money(row.budgetMinor, row.currency)])}
                  <span className="pm-bar" aria-hidden="true"><span style={{ width: `${row.usedPct}%` }} /></span>
                </td>
                <td>{row.starts}</td>
                <td>{row.ends}</td>
                <td><div className="pm-actions">
                  {may.edit ? <button data-command="admin.riders.promoEdit" type="button" className="pf-button" onClick={() => onAction("edit", p)}>{tr("Edit")}</button> : null}
                  {may.start ? <button data-command="admin.riders.promoToggle" type="button" className="pf-button primary" onClick={() => onAction("start", p)}>{tr("Start")}</button> : null}
                  {may.pause ? <button data-command="admin.riders.promoToggle" type="button" className="pf-button" onClick={() => onAction("pause", p)}>{tr("Pause")}</button> : null}
                  {may.budget ? <button data-command="admin.riders.promoEdit" type="button" className="pf-button" onClick={() => onAction("budget", p)}>{tr("Change budget")}</button> : null}
                  {may.end ? <button data-command="admin.riders.promoStop" type="button" className="pf-button danger" onClick={() => onAction("end", p)}>{tr("End")}</button> : null}
                  <button data-command="admin.promo.view" type="button" className="pf-button" onClick={() => onAction("results", p)}>{tr("Results")}</button>
                </div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
