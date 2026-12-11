import { tr } from "../../i18n";
import type { PromotionOverlap } from "../../api/promotionOverlap.ts";

/**
 * Owner rule: a rider is in one promotion at a time. A WARNING, never a block: this promotion can be saved and started;
 * riders held by another promotion stay there and join this one when that one ends. One line per other promotion: the
 * count (or "all"), an "Open A" link, and up to 20 rider names.
 */
export function OverlapPanel({ overlaps, riders = [], onOpen }: { overlaps: readonly PromotionOverlap[]; riders?: readonly { id: string; name: string }[]; onOpen?: (promotionId: string) => void }) {
  if (overlaps.length === 0) return null;
  const nameOf = (id: string) => riders.find((r) => r.id === id)?.name ?? id;
  return (
    <div className="pf-overlap warning" role="note" data-testid="promotion-held-riders">
      <b>{tr("A rider is in one promotion at a time. You can still save and start this one.")}</b>
      <ul>
        {overlaps.map((o) => (
          <li key={o.promotionId} data-held-by={o.promotionId}>
            <span>
              {o.riders === "all"
                ? tr("All riders shared with promotion {0} are already in it. They'll join this one when {0} ends or their rides on {0} are used.", [o.name])
                : o.riders === 1
                  ? tr("1 rider is already in promotion {0}. They'll join this one when {0} ends or their rides on {0} are used.", [o.name])
                  : tr("{0} riders are already in promotion {1}. They'll join this one when {1} ends or their rides on {1} are used.", [o.riders, o.name])}
            </span>
            {onOpen ? <> <button data-command="admin.promo.view" type="button" className="pf-link" onClick={() => onOpen(o.promotionId)}>{tr("Open {0}", [o.name])}</button></> : null}
            {o.riderIds.length ? <span className="pf-hint"> {o.riderIds.map(nameOf).join(", ")}{typeof o.riders === "number" && o.riders > o.riderIds.length ? ` ${tr("and {0} more", [o.riders - o.riderIds.length])}` : ""}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
