import { useState } from "react";
import { currentLanguage, tr, trx } from "../../i18n";
import { ConfirmInfo } from "../../ui/ConfirmInfo";
import { Modal } from "../../ui/Modal";
import { formatCurrencyMoney, type Market } from "../../markets/markets.ts";
import type { Promotion } from "../../api/promotions.ts";
import { budgetProblem, nameOf } from "./promotionWire.ts";
import { OverlapPanel } from "../promotionForm/OverlapPanel.tsx";
import type { PromotionOverlap } from "../../api/promotionOverlap.ts";

/**
 * The confirm step of Start, Pause, End and Change budget. Each says in plain words what happens, who it affects and
 * how to take it back; the "!" opens the full explanation. The server's refusal (`failure`) shows in the dialog.
 */
export type DialogAction = "start" | "pause" | "end" | "budget";
type Props = {
  action: DialogAction; promotion: Promotion; countryName: string; busy: boolean; failure: string; onClose: () => void; onConfirm: (budgetMinor?: number) => void;
  /** Start only (owner hard rule, one promotion per rider at a time): the overlaps seen in the list, or the server's 409. Start is blocked while there is one. */
  overlaps?: readonly PromotionOverlap[];
  riders?: readonly { id: string; name: string }[];
  onOpenPromotion?: (promotionId: string) => void;
};

export function PromotionActionDialog({ action, promotion, countryName, busy, failure, onClose, onConfirm, overlaps = [], riders, onOpenPromotion }: Props) {
  const blocked = action === "start" && overlaps.length > 0;
  const digits = promotion.currency === "TND" ? 3 : 2;
  const scale = 10 ** digits;
  const [budget, setBudget] = useState<string>(String(promotion.budget.amountMinor / scale));
  const name = nameOf(promotion.names, currentLanguage());
  const money = (minor: number) => formatCurrencyMoney(minor, promotion.currency as Market["currency"]);
  const budgetMinor = budget.trim() === "" || Number.isNaN(Number(budget)) ? null : Math.round(Number(budget) * scale);
  const problem = action === "budget" ? budgetProblem(budgetMinor, promotion.budgetUsed.amountMinor) : null;
  const title = { start: tr("Start {0}?", [name]), pause: tr("Pause {0}?", [name]), end: tr("End {0}?", [name]), budget: tr("Change the budget of {0}", [name]) }[action];
  const what = {
    start: tr("Riders chosen for this promotion in {0} get {1}% off from its start day. Movera pays the discount; the driver earns the full price.", [countryName, promotion.percentOff]),
    pause: tr("No new ride gets this discount while it is paused. Rides already booked with the discount keep it."),
    end: tr("The promotion ends now, for good. No new ride gets this discount. An ended promotion cannot be started again."),
    budget: tr("The most Movera pays for this promotion changes. When the budget is used up, the promotion pauses by itself."),
  }[action];
  const undo = {
    start: tr("Press Pause or End on the list."),
    pause: tr("Press Start on the list."),
    end: tr("It cannot be taken back. Make a new promotion instead."),
    budget: tr("Change the budget again."),
  }[action];
  const button = { start: tr("Start"), pause: tr("Pause"), end: tr("End promotion"), budget: tr("Save the budget") }[action];
  const label = busy ? tr("Saving.") : button;
  return (
    <Modal open title={title} onClose={onClose}>
      <div className="live-form pm-dialog" data-testid="promotion-dialog" data-action={action}>
        <p>{what}</p>
        {action === "start" && promotion.audience === "everyone" ? <p className="pf-note" data-testid="promotion-everyone-blocks"><b>{tr("While this runs, no other promotion can be started in this country.")}</b></p> : null}
        {action === "budget" ? (
          <>
            <p className="pf-hint">{tr("Used so far: {0} of {1}.", [money(promotion.budgetUsed.amountMinor), money(promotion.budget.amountMinor)])}</p>
            <label className="pf-field">
              <span className="pf-label">{tr("New budget ({0})", [promotion.currency])}</span>
              <input type="number" min={0} step="any" value={budget} aria-label={tr("New budget ({0})", [promotion.currency])} onChange={(e) => setBudget(e.target.value)} />
            </label>
            {problem ? <p className="pf-error" role="alert">{trx(problem)}</p> : null}
          </>
        ) : null}
        <ConfirmInfo
          what={what}
          where={tr("Only {0}. No other country changes.", [countryName])}
          change={action === "budget" && budgetMinor !== null ? tr("Budget: {0} → {1}", [money(promotion.budget.amountMinor), money(budgetMinor)]) : undefined}
          who={tr("The riders chosen for this promotion in {0}, and their drivers on those rides.", [countryName])}
          when={tr("At once, for rides priced from now on.")}
          money={tr("Movera pays the discount as credit to the driver, up to the budget. Riders pay in the car.")}
          undo={undo}
          command={action === "end" ? "admin.riders.promoStop" : action === "budget" ? "admin.riders.promoEdit" : "admin.riders.promoToggle"}
        />
        {blocked ? <OverlapPanel overlaps={overlaps} riders={riders} onOpen={onOpenPromotion} mode="refused" /> : null}
        {failure && !blocked ? <p className="pf-error" role="alert" data-testid="promotion-dialog-failure">{failure}</p> : null}
        <div className="actions">
          <button type="button" data-command="admin.confirm.cancel" className="secondary-btn" onClick={onClose}>{tr("Cancel")}</button>
          {action === "budget" ? <button type="button" data-command="admin.riders.promoEdit" className="primary-btn" disabled={busy || problem !== null} onClick={() => onConfirm(budgetMinor ?? undefined)}>{label}</button> : null}
          {action === "end" ? <button type="button" data-command="admin.riders.promoStop" className="primary-btn" disabled={busy} onClick={() => onConfirm()}>{label}</button> : null}
          {action === "start" || action === "pause" ? <button type="button" data-command="admin.riders.promoToggle" className="primary-btn" disabled={busy || blocked} onClick={() => onConfirm()}>{label}</button> : null}
        </div>
      </div>
    </Modal>
  );
}
