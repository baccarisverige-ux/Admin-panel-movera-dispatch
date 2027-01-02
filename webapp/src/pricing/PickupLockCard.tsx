import { Link } from "react-router";
import { tr } from "../i18n";
import { NumberField } from "./NumberField";
import { PICKUP_LOCK, type PickupLockState } from "./pickupLock";

/**
 * v0.18.222 (contract.json#pickupLock; mockup docs/mockups/pickup-lock-0.18.222.png, OK'd 2026-12-13): Pricing › Fees,
 * "Set pickup circle: price kept, no new lookup within X m" (owner order 2026-12-14; was "Pin move before booking: price
 * never higher within X m"), under "Shortest trip". Country standard: own or default.
 * A zone: its own value ("Own value", "Use country standard") or the country's (source standard). An older server
 * serves no pickupLock: read-only "Needs the server update (0.18.222)" and nothing is sent. Linked to Dispatch ›
 * Booking "Pickup move after accept" (the move AFTER booking, a separate rule).
 */
export function PickupLockCard({ lock, was, isStandard, canEdit, changed, invalid, dispatchHref, onChange }: {
  lock: PickupLockState | null | undefined;
  /** The published radius. */
  was: number | undefined;
  isStandard: boolean;
  canEdit: boolean;
  changed: boolean;
  invalid: boolean;
  dispatchHref: string;
  onChange: (next: PickupLockState) => void;
}) {
  const title = tr("Set pickup circle: price kept, no new lookup within");
  const badge = !lock ? null
    : lock.useStandard ? tr("Follows the country standard after Publish")
    : lock.source === "own" ? (isStandard ? null : tr("Own value"))
    : lock.source === "standard" ? tr("Country standard")
    : tr("Default");
  return (
    <div className="fee-card" data-testid="fees-pickup-lock" data-source={lock ? (lock.useStandard ? "use-standard" : lock.source) : "not-served"}>
      <div>
        <strong>{title}</strong>
        <small>{tr("The rider app draws a circle of this radius around the pickup of the price shown. While the pin stays inside it: no new price and no new address lookup (no Google call), the price shown is kept (same zone, same airport fee). Outside it, a new price. 0 = off.")}</small>
        {badge ? <small className="fine-print" data-testid="pickup-lock-badge">{badge}</small> : null}
        <small className="fine-print" data-testid="pickup-lock-after-booking">
          {tr("After booking:")} <Link to={dispatchHref}>{tr("Dispatch › Rides & stops › “Pickup move after accept”")}</Link>{" "}{tr("is a separate rule, for moves once a driver has accepted.")}
        </small>
        {!lock ? <small className="fine-print" role="note" data-testid="pickup-lock-old-server">{tr("Needs the server update (0.18.222)")}</small> : null}
      </div>
      <div>
        <NumberField whole info="pricing.fee.pickupLock" label={title} was={was} value={lock ? lock.meters : PICKUP_LOCK.default} unit="m" step={10} min={PICKUP_LOCK.min} max={PICKUP_LOCK.max}
          disabled={!canEdit || !lock || Boolean(lock.useStandard)} changed={changed} invalid={invalid}
          // The box is off while "Use country standard" waits; without that mark a number put back is the published one again.
          onChange={(meters) => lock && onChange({ meters, source: lock.source, served: lock.served })} />
        {lock && !isStandard && lock.source === "own" && !lock.useStandard && canEdit ? (
          <button data-command="admin.pricing.edit" type="button" className="dash-btn small ghost" data-testid="pickup-lock-use-standard"
            onClick={() => onChange({ ...lock, useStandard: true })}>{tr("Use country standard")}</button>
        ) : null}
      </div>
    </div>
  );
}
