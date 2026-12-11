import { tr } from "../../i18n";
import type { BadgeLanguage, BadgeRow } from "../../api/categoryBadge";
import { previewOf } from "./badgeLook";

/**
 * Rider sees (live preview), job 1 A-3 (mockup riders-promotions-badges-with-phone.png): the Choose a ride list as the
 * rider app draws it; the selected ride carries the badge on the frame's top edge (Always shown) or before its
 * description (closes to the left in the app). Only the selected ride shows a badge.
 */
export function BadgePhonePreview({ rows, selected, lang, onSelect }: { rows: BadgeRow[]; selected: string; lang: BadgeLanguage; onSelect: (id: string) => void }) {
  return (
    <aside className="bl-phone-wrap" aria-label={tr("Rider sees (live preview)")}>
      <h3>{tr("Rider sees (live preview)")}</h3>
      <div className="bl-phone">
        <p className="bl-phone-title">{tr("Choose a ride")}</p>
        {rows.map((row) => {
          const on = row.categoryId === selected;
          const p = previewOf(row.badge, lang);
          const pill = on && p.shown ? (
            <span className={`bl-badge ${p.place === "edge" ? "edge" : "inline"}`} data-place={p.place} style={{ background: p.colour, color: p.ink, outline: p.outline ? `1px solid ${p.ink}` : undefined }}>{p.word}</span>
          ) : null;
          return (
            <button data-command="admin.promo.badgeView" key={row.categoryId} type="button" className={on ? "bl-ride on" : "bl-ride"} aria-pressed={on} onClick={() => onSelect(row.categoryId)}>
              {p.place === "edge" ? pill : null}
              <span className="bl-car" aria-hidden="true" />
              <span className="bl-ride-text">
                <b>{row.label} <small>· {row.seats}</small></b>
                <span className="fine">{p.place === "description" ? pill : null}{row.line}</span>
              </span>
            </button>
          );
        })}
        <div className="bl-pay"><small>{tr("Personal")}</small><b>{tr("Pay in car")}</b></div>
        <div className="bl-select">{tr("Select {0}", [rows.find((r) => r.categoryId === selected)?.label ?? ""])}</div>
      </div>
    </aside>
  );
}
