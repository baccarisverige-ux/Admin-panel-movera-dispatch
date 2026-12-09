import { useEffect, useMemo, useState } from "react";
import { currentLanguage, tr } from "../../i18n";
import { SettingInfo } from "../../ui/SettingInfo";
import { ConfirmInfo } from "../../ui/ConfirmInfo";
import { BADGE_SERVE_COMMAND } from "../../commands/registry";
import { ColourPicker } from "../../ui/ColourPicker";
import {
  BADGE_LANGUAGES,
  BADGE_MAX_CHARS,
  BADGE_READY_LIST,
  BADGE_SERVE_DEFAULT,
  readBadgeRows,
  readBadgeServe,
  saveBadge,
  saveBadgeServe,
  type BadgeHttp,
  type BadgeLanguage,
  type BadgeRow,
  type CategoryBadge,
} from "../../api/categoryBadge";
import { badgeErrors, choosePreset, previewOf, setAlways, setColour, setOn, setWord, startOwnWords } from "./badgeLook";
import { BadgePhonePreview } from "./BadgePhonePreview";

const OWN = "__own__";

/**
 * Riders › Promotions › Badges & look (job 1 A-3; contract 0.18.208 CategoryDef.badge; mockups
 * riders-promotions-badges-with-phone.png + admin-ride-badges-final.png without the band / price-tag rows = Lane B).
 * One row per real, not archived category (GET /admin/categories). Each row saves on its own with
 * PUT /admin/categories/{id}/badge. Free words show "The claim must be true"; the server logs the author and time.
 */
export function BadgesLookTab({ http, canEdit }: { http: BadgeHttp; canEdit: boolean }) {
  const [rows, setRows] = useState<BadgeRow[] | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState("");
  const [picker, setPicker] = useState<string | null>(null);
  const [serve, setServe] = useState(BADGE_SERVE_DEFAULT);
  const [confirmServe, setConfirmServe] = useState<boolean | null>(null);
  const [notice, setNotice] = useState("");
  const lang = (["sv", "en", "fr"].includes(currentLanguage()) ? currentLanguage() : "en") as BadgeLanguage;

  useEffect(() => {
    let alive = true;
    readBadgeRows(http)
      .then((list) => {
        if (!alive) return;
        setRows(list);
        setSaved(Object.fromEntries(list.map((r) => [r.categoryId, JSON.stringify(r.badge)])));
        setSelected(list[0]?.categoryId ?? "");
      })
      .catch(() => alive && setNotice(tr("Could not load the rides. Try again.")));
    void readBadgeServe(http).then((v) => alive && setServe(v));
    return () => { alive = false; };
  }, [http]);

  const update = (id: string, change: (b: CategoryBadge) => CategoryBadge) =>
    setRows((list) => list?.map((r) => (r.categoryId === id ? { ...r, badge: change(r.badge) } : r)) ?? null);
  const pickerRow = useMemo(() => rows?.find((r) => r.categoryId === picker), [rows, picker]);

  const save = async (row: BadgeRow) => {
    if (badgeErrors(row.badge).length) return;
    try {
      await saveBadge(http, row.categoryId, row.badge);
      setSaved((s) => ({ ...s, [row.categoryId]: JSON.stringify(row.badge) }));
      setNotice(tr("Saved."));
    } catch {
      setNotice(tr("Could not save. Try again."));
    }
  };

  if (!rows) return <p role="status">{notice || tr("Loading…")}</p>;
  return (
    <div className="bl-layout">
      <section className="bl-card">
        <h2>{tr("Badges & look")} <SettingInfo id="pricing.category.badge" label={tr("Badges & look")} /></h2>
        <p className="fine">{tr("A small word shown on the ride the rider has selected on Choose a ride. Nothing to do with discounts.")}</p>
        <div className="bl-serve">
          <label className="bl-toggle">
            <input type="checkbox" role="switch" aria-label={tr("Show badges in the rider app")} checked={serve} disabled={!canEdit} onChange={(e) => setConfirmServe(e.target.checked)} />
            <span>{tr("Show badges in the rider app")}</span>
          </label>
          <SettingInfo id="pricing.category.badge.serve" label={tr("Show badges in the rider app")} />
          <span className="fine">{serve ? tr("On: riders see the badges below.") : tr("Off: riders see the app's built-in words. Default off.")}</span>
        </div>
        <p role="status" className="gr-status">{notice}</p>
        <table className="bl-table">
          <thead><tr><th>{tr("Ride")}</th><th>{tr("On")}</th><th>{tr("Word (en / sv / fr)")}</th><th>{tr("Always shown")}</th><th>{tr("Colour")}</th><th>{tr("Rider sees")}</th><th /></tr></thead>
          <tbody>
            {rows.map((row) => {
              const b = row.badge;
              const errors = badgeErrors(b);
              const p = previewOf(b, lang);
              const dirty = saved[row.categoryId] !== JSON.stringify(b);
              return (
                <tr key={row.categoryId} data-category={row.categoryId}>
                  <td><b>{row.label}</b><br /><span className="fine">{row.line}</span></td>
                  <td>
                    {/* info-at: pricing.category.badge */}
                    <label className="bl-toggle"><input type="checkbox" role="switch" aria-label={tr("{0} badge on", [row.label])} checked={b.on} disabled={!canEdit} onChange={(e) => update(row.categoryId, (x) => setOn(x, e.target.checked))} /></label>
                  </td>
                  <td className="bl-words">
                    {/* info-at: pricing.category.badge */}
                    <select aria-label={tr("{0} word", [row.label])} disabled={!canEdit} value={b.preset ?? OWN} onChange={(e) => update(row.categoryId, (x) => (e.target.value === OWN ? startOwnWords(x) : choosePreset(x, e.target.value)))}>
                      {BADGE_READY_LIST.map((w) => <option key={w.key} value={w.key}>{w[lang]}</option>)}
                      <option value={OWN}>{tr("Write own words")}</option>
                    </select>
                    {BADGE_LANGUAGES.map((l) => (
                      <label key={l} className="bl-word"><span>{l}</span>
                        {/* info-at: pricing.category.badge */}
                        <input type="text" value={b.text[l]} maxLength={BADGE_MAX_CHARS} readOnly={!canEdit || Boolean(b.preset)} aria-label={`${row.label} ${l}`} onChange={(e) => update(row.categoryId, (x) => setWord(x, l, e.target.value))} />
                        <small className="fine">{b.text[l].length}/{BADGE_MAX_CHARS}</small>
                      </label>
                    ))}
                    {!b.preset ? <p className="gr-warn">{tr("The claim must be true. Your name and the time are saved.")}</p> : null}
                    {errors.includes("invalid_badge_text") ? <p role="alert" className="gr-warn">{tr("Write the word in sv, en and fr, 1 to 24 characters.")}</p> : null}
                  </td>
                  {/* info-at: pricing.category.badge */}
                  <td><label className="bl-toggle"><input type="checkbox" role="switch" aria-label={tr("{0} always shown", [row.label])} checked={b.always} disabled={!canEdit} onChange={(e) => update(row.categoryId, (x) => setAlways(x, e.target.checked))} /></label>
                    <br /><span className="fine">{b.always ? tr("On the frame edge") : tr("Before the description, 1.6 s")}</span></td>
                  <td>
                    <button data-command="admin.promo.badgeView" type="button" className="bl-colour" disabled={!canEdit} onClick={() => setPicker(row.categoryId)} aria-label={tr("{0} colour", [row.label])}>
                      <span className="cp-swatch" style={{ background: p.colour }} aria-hidden="true" /> {b.colour} ▾
                    </button>
                    {errors.includes("invalid_colour") ? <p role="alert" className="gr-warn">{tr("Write a colour as # and 6 letters or numbers, for example #2563EB.")}</p> : null}
                  </td>
                  <td>{p.shown ? <span className="bl-badge" style={{ background: p.colour, color: p.ink, outline: p.outline ? `1px solid ${p.ink}` : undefined }}>{p.word}</span> : <span className="fine">{tr("nothing")}</span>}</td>
                  <td>{canEdit ? <button data-command="admin.promo.badgeSave" type="button" className="dash-btn small" disabled={!dirty || errors.length > 0} onClick={() => void save(row)}>{tr("Save")}</button> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="fine">{tr("The colour box opens the full picker (any colour, 8 quick picks). Text turns black/white by itself.")}</p>
      </section>
      <BadgePhonePreview rows={rows} selected={selected} lang={lang} onSelect={setSelected} />
      {pickerRow ? (
        <ColourPicker
          title={tr("Badge colour — {0}", [pickerRow.label])}
          value={pickerRow.badge.colour}
          word={previewOf(pickerRow.badge, lang).word}
          line={pickerRow.line}
          onClose={() => setPicker(null)}
          onSave={(hex) => { update(pickerRow.categoryId, (x) => setColour(x, hex)); setPicker(null); }}
        />
      ) : null}
      {confirmServe !== null ? (
        <div className="modal open" role="presentation">
          <div className="modal-card" role="dialog" aria-modal="true" aria-label={tr("Confirm")}>
            <h3>{tr("Confirm")}</h3>
            <ConfirmInfo what={confirmServe ? tr("Riders will see the badges set here on Choose a ride.") : tr("Riders will see the app's built-in words again.")} command={BADGE_SERVE_COMMAND} />
            <p>{confirmServe ? tr("Riders will see the badges set here on Choose a ride.") : tr("Riders will see the app's built-in words again.")}</p>
            <button data-command="admin.promo.badgeServe" type="button" className="primary-btn" onClick={() => { const v = confirmServe; setConfirmServe(null); void saveBadgeServe(http, v).then(() => { setServe(v); setNotice(tr("Saved.")); }).catch(() => setNotice(tr("Could not save. Try again."))); }}>{tr("Confirm")}</button>
            <button data-command="admin.promo.badgeView" type="button" className="secondary-btn" onClick={() => setConfirmServe(null)}>{tr("Cancel")}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
