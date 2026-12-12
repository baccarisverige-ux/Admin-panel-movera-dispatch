import { tr, trx } from "../../i18n";
import type { Market } from "../../markets/markets.ts";
import { SettingInfo } from "../../ui/SettingInfo";

/**
 * P5: ONE setting, "Promotions on in this country", for the country chosen in the admin top selector (never a list
 * of countries). Stored in that country's settings document as promotions.enabled, default OFF; off until the
 * accountant answers there. Changing country at the top shows that country's value.
 */
export function PromotionsEnabledSetting({ market, on, canEdit, onChange }: { market: Market; on: boolean; canEdit: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="pf-setting">
      <label className="pf-switch">
        <input type="checkbox" role="switch" checked={on} disabled={!canEdit} onChange={(e) => onChange(e.target.checked)} />
        <b>{tr("Promotions on in this country")}</b>
      </label>
      <SettingInfo id="riders.promotions.enabled" label={tr("Promotions on in this country")} />
      <span className="pf-hint">{on ? tr("Country: {0} (selected at the top). On: riders in {0} can get promotions.", [trx(market.name)]) : tr("Country: {0} (selected at the top). Off: no rider in {0} sees or can use any promotion.", [trx(market.name)])}</span>
      {on ? null : <span className="pf-badge">{tr("Off until the accountant answers")}</span>}
    </div>
  );
}
