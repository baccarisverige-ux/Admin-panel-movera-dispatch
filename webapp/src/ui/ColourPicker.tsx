import { useEffect, useState } from "react";
import { tr } from "../i18n";
import { BADGE_QUICK_PICKS, isHexColour, pushRecentColour, readRecentColours } from "../api/categoryBadge";
import { inkFor, needsOutline } from "./contrast";

/**
 * Colour picker (job 1 A-3; mockup admin-colour-picker-all-colours.png): any colour (native picker), a hex field checked
 * as you type, 8 quick picks and the last 8 colours used (browser storage, try/catch). Text turns black or white itself.
 */
export function ColourPicker({ title, value, word, line, onSave, onClose }: { title: string; value: string; word: string; line: string; onSave: (hex: string) => void; onClose: () => void }) {
  const [hex, setHex] = useState(value);
  const [recent, setRecent] = useState<string[]>(() => readRecentColours());
  const ok = isHexColour(hex);
  const shown = ok ? hex.toUpperCase() : value;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const swatch = (c: string, label: string) => (
    <button data-command="admin.promo.badgeView" key={label} type="button" className="cp-swatch" style={{ background: c }} aria-label={`${label} ${c}`} title={c} aria-pressed={shown === c} onClick={() => setHex(c)} />
  );
  const sample = (c: string) => (
    <span className="bl-badge" style={{ background: c, color: inkFor(c), outline: needsOutline(c) ? `1px solid ${inkFor(c)}` : undefined }}>{word}</span>
  );
  return (
    <div className="modal open" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card cp-card" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <p className="fine">{tr("Any colour. Text turns black or white by itself so it is always readable.")}</p>
        <div className="cp-body">
          <input type="color" className="cp-native" aria-label={tr("Pick any colour")} value={shown.toLowerCase()} onChange={(e) => setHex(e.target.value.toUpperCase())} />
          <div className="cp-side">
            <label className="cp-label">{tr("Hex")}
              <span className="cp-hexrow">
                <input type="text" value={hex} maxLength={7} aria-invalid={!ok} onChange={(e) => setHex(e.target.value.trim())} />
                <span className="cp-swatch big" style={{ background: shown }} aria-hidden="true" />
              </span>
            </label>
            {!ok ? <p role="alert" className="gr-warn">{tr("Write a colour as # and 6 letters or numbers, for example #2563EB.")}</p> : null}
            <p className="cp-label">{tr("Quick picks")}</p>
            <div className="cp-row">{BADGE_QUICK_PICKS.map((c, i) => swatch(c, `${tr("Quick pick")} ${i + 1}`))}</div>
            {recent.length ? <><p className="cp-label">{tr("Recent")}</p><div className="cp-row">{recent.map((c, i) => swatch(c, `${tr("Recent")} ${i + 1}`))}</div></> : null}
            <p className="cp-label">{tr("Preview")}</p>
            <p className="cp-preview">{sample(shown)} <span className="fine">{line}</span></p>
            <p className="cp-preview">{sample("#EAB308")} <span className="fine">{tr("light colour → dark text")}</span></p>
            <div className="cp-actions">
              <button data-command="admin.promo.badgeView" type="button" className="primary-btn" disabled={!ok} onClick={() => { setRecent(pushRecentColour(hex)); onSave(hex.toUpperCase()); }}>{tr("Save")}</button>
              <button data-command="admin.promo.badgeView" type="button" className="secondary-btn" onClick={onClose}>{tr("Cancel")}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
