import { MapPinOff } from "lucide-react";
import { STALE_FIX_RANGE } from "../config/staleFix";
import { tr, trn } from "../i18n";
import { NumberField } from "./NumberField";

type Props = { value: number; saved: number; canEdit: boolean; onStandard: boolean; onChange: (minutes: number) => void };

/**
 * Contract v0.18.218 (contract.json#staleFix; owner "A: stay visible", default 20 min): Pricing › Tips & limits ›
 * "Parked cars with an old position" — how long the last position of a car that stands still keeps counting for the
 * rider's map and for offers while the driver's phone keeps sending it (CountryRules.staleFixMaxMinutes), on the
 * country Standard only; read-only on a zone. Default 20 minutes, 5 to 60.
 */
export function StaleFixCard({ value, saved, canEdit, onStandard, onChange }: Props) {
  return (
    <div className="fee-card" data-testid="stale-fix">
      <div>
        <strong>{trn("{0} Parked cars with an old position", <MapPinOff size={14} aria-hidden="true" />)}</strong>
        <small>{tr("A driver app in the background on a phone that stands still sends its last position again. For this many minutes such a parked car stays on the rider's map and gets offers, with the distance from that last point. A car that was moving, or a phone that stops sending, keeps the 5-minute rule. The live map shows “Old position · measured X min ago”.")}</small>
        {!onStandard ? <small className="dx-note">{tr("Set for the whole country: choose the country Standard at the top to change it.")}</small> : null}
      </div>
      <NumberField whole info="tips.staleFixMaxMinutes" label={tr("Old position of a parked car counts for")} was={saved} value={value} unit={tr("min")} step={1} min={STALE_FIX_RANGE.min} max={STALE_FIX_RANGE.max} disabled={!canEdit || !onStandard} changed={value !== saved} onChange={(minutes) => onChange(Math.round(minutes))} />
    </div>
  );
}
