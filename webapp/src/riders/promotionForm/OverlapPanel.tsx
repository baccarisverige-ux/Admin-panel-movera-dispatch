import { tr } from "../../i18n";
import type { PromotionOverlap } from "../../api/promotionOverlap.ts";

/**
 * Owner hard rule: a rider can join a new promotion only after their current one has ended. This panel names each other
 * promotion that has not ended (a link to it, where it can be ended), its dates, and the riders in both: the count, the names (or ids) for picked riders, "all riders" for everyone. While it
 * shows, Save and Start are blocked. The same panel shows the server's own refusal (409 promotion_overlap).
 */
export function OverlapPanel({ overlaps, riders = [], onOpen, mode }: { overlaps: readonly PromotionOverlap[]; riders?: readonly { id: string; name: string }[]; onOpen?: (promotionId: string) => void; mode: "warning" | "refused" }) {
  if (overlaps.length === 0) return null;
  const nameOf = (id: string) => riders.find((r) => r.id === id)?.name ?? id;
  return (
    <div className={mode === "warning" ? "pf-overlap warning" : "pf-overlap"} role={mode === "warning" ? "note" : "alert"} data-testid="promotion-overlap" data-mode={mode}>
      <b>{mode === "warning" ? tr("These riders are in another promotion. You can save this as a draft. It can start only after that promotion has ended.") : tr("A rider can be in one promotion at a time. Change the riders, or end that promotion first. The draft stays saved.")}</b>
      <ul>
        {overlaps.map((o) => (
          <li key={o.promotionId} data-overlap={o.promotionId}>
            {onOpen ? <button data-command="admin.promo.view" type="button" className="pf-link" onClick={() => onOpen(o.promotionId)}>{o.name}</button> : <b>{o.name}</b>}
            {o.starts && o.ends ? <span> · {o.starts} – {o.ends}</span> : null}
            <span> · {o.riders === "all" ? tr("all riders are in both") : o.riders === 1 ? tr("1 rider is in both") : tr("{0} riders are in both", [o.riders])}</span>
            {o.riderIds.length ? <span className="pf-hint"> {o.riderIds.map(nameOf).join(", ")}{typeof o.riders === "number" && o.riders > o.riderIds.length ? " …" : ""}</span> : null}
          </li>
        ))}
      </ul>
      <span className="pf-hint">{tr("Open it to end it. Dates do not matter: the riders are free only when that promotion has ended.")}</span>
    </div>
  );
}
