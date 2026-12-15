import { CircleDot } from "lucide-react";
import { tr, trn } from "../i18n";
import { SettingInfo } from "../ui/SettingInfo";
import { NumberField } from "./NumberField";
import { PICKUP_LOCK_METERS, type PickupLock } from "./pickupLock";

type Props = {
  /** The draft's value; undefined = the server did not serve it (an older server): no control. */
  lock: PickupLock | undefined;
  /** The value the server served (what a publish compares with). */
  published: PickupLock | undefined;
  /** The country standard itself: no "Follow country" there. */
  onStandard: boolean;
  canEdit: boolean;
  invalid: boolean;
  onChange: (next: PickupLock) => void;
};

/**
 * v0.18.222 Fable 2 M11 (contract.json#pickupLock.admin, circle.admin): Pricing › Fees "Set pickup circle: price kept,
 * no new lookup within X m" (0 to 1000 m, default 300, 0 = off). On a zone: "Follow country" (no own value, the zone
 * uses its country standard's circle) or the zone's own value. Published with the pricing document; only a change made
 * here is sent (pricing/pickupLock.ts).
 */
export function PickupLockCard({ lock, published, onStandard, canEdit, invalid, onChange }: Props) {
  if (!lock) return null;
  const follows = !onStandard && lock.source !== "own";
  // The country's value is known only when the server served the zone as following it.
  const countryMeters = published && published.source !== "own" ? published.meters : null;
  return (
    <div className="fee-card" data-testid="pickup-lock">
      <div>
        <strong>{trn("{0} Set pickup circle", <CircleDot size={14} aria-hidden="true" />)}</strong>
        <small>{tr("Price kept, no new lookup within this many metres: the rider moves the pickup pin inside the circle without a new price or address lookup. 0 = off.")}</small>
      </div>
      {onStandard ? null : (
        <div className="pickup-lock-follow">
          <label className="mini-switch"><input type="checkbox" aria-label={tr("Follow country")} data-testid="pickup-lock-follow" checked={follows} disabled={!canEdit} onChange={(event) => onChange(event.target.checked ? { meters: countryMeters ?? lock.meters, source: "standard" } : { meters: lock.meters, source: "own" })} /><span aria-hidden="true"><i /></span>{tr("Follow country")}</label><SettingInfo id="pricing.pickupLock.follow" label={tr("Follow country")} />
        </div>
      )}
      {follows ? (
        <small className="dx-note" data-testid="pickup-lock-follows">{countryMeters !== null ? trn("This zone follows the country: {0} m.", countryMeters) : tr("This zone will follow the country after you publish.")}</small>
      ) : (
        <NumberField info="pricing.pickupLock.meters" label={tr("Set pickup circle")} value={lock.meters} unit="m" step={10} min={PICKUP_LOCK_METERS.min} max={PICKUP_LOCK_METERS.max} disabled={!canEdit} changed={published?.source !== lock.source || published?.meters !== lock.meters} invalid={invalid} onChange={(value) => onChange({ meters: Math.round(value), source: "own" })} />
      )}
    </div>
  );
}
