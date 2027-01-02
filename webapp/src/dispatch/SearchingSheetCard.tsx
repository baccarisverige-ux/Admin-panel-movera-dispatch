import { ArrowDown, ArrowUp, ImagePlus } from "lucide-react";
import { useState } from "react";
import { Card, Num, Row } from "./fields";
import type { ZoneDispatch } from "./rules";
import { CARD_TEXT_MAX, compressUpload, imageFromLink, moveCard, searchingSheetOf, type CardLang, type SearchingCard, type SearchingSheet } from "./searchingSheet";
import { tr, trx } from "../i18n";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean };
const LANGS = [["sv", "Svenska"], ["fr", "Français"], ["en", "English"]] as const;
const NAMES: Record<SearchingCard["id"], string> = { safety: "Your safety", payment: "Pay in the car", places: "Save your places", game: "Movera Race" };

/** An image field: upload (compressed in the browser) or an https link; Remove = the app's built-in picture. */
function ImageField({ value, label, disabled, onChange }: { value: string | null; label: string; disabled: boolean; onChange: (next: string | null) => void }) {
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="gr-image-row">
      {value ? <img src={value} alt={label} style={{ width: 56, height: 40, objectFit: "cover", borderRadius: 6 }} /> : <small>{tr("Built-in picture")}</small>}
      <label className="dash-btn small ghost gr-upload">{tr("Upload image")}<input type="file" accept="image/jpeg,image/png,image/webp" aria-label={tr("Upload image")} disabled={disabled} onChange={(e) => { const file = e.target.files?.[0]; if (!file) return; void compressUpload(file).then((url) => { setError(url ? null : tr("The picture is too large. Choose a smaller one.")); if (url) onChange(url); }); }} /></label>
      {/* info-skip: part of the image field, explained by its row's i */}<input aria-label={tr("Image link")} placeholder="https://" value={link} disabled={disabled} onChange={(e) => setLink(e.target.value)} />
      <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" disabled={disabled || !link} onClick={() => { const url = imageFromLink(link); setError(url ? null : tr("Use an https link.")); if (url) { onChange(url); setLink(""); } }}>{tr("Use link")}</button>
      {value ? <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" disabled={disabled} onClick={() => onChange(null)}>{tr("Remove image")}</button> : null}
      {error ? <small role="alert">{error}</small> : null}
    </span>
  );
}

/**
 * v0.18.192 (owner 2026-11-30 "Ok so now build"; contract.json#searchingSheet.setting): Dispatch › Safety "Searching
 * sheet cards", the rider document's searchingSheet.
 */
export function SearchingSheetCard({ zone, onChange, disabled }: Props) {
  const sheet = searchingSheetOf(zone.searchingSheet);
  const save = (next: SearchingSheet) => onChange({ ...zone, searchingSheet: next });
  const setCard = (index: number, patch: Partial<SearchingCard>) => save({ ...sheet, cards: sheet.cards.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const setText = (index: number, part: "title" | "text" | "button", lang: keyof CardLang, value: string) => setCard(index, { [part]: { ...sheet.cards[index]![part], [lang]: value.slice(0, CARD_TEXT_MAX[part]) } });
  return (
    <Card title={tr("Searching sheet cards")} tone="blue" icon={<ImagePlus size={18} />} help={tr("The cards the rider swipes while the app searches for a driver, one card at a time. Order here = the order in the app.")}>
      <Row info="dispatch.searchingSheet.autoAdvanceSeconds" label={tr("Auto-advance (s)")} help={tr("0 = off, or 3 to 60 s. The cards change by themselves for one round, then stop on the first card.")}>
        <Num whole label={tr("Auto-advance (s)")} value={sheet.autoAdvanceSeconds} unit="s" min={0} max={60} disabled={disabled} onChange={(s) => { const v = Math.min(60, Math.max(0, Math.round(s))); save({ ...sheet, autoAdvanceSeconds: v > 0 && v < 3 ? 3 : v }); }} />
      </Row>
      <Row info="dispatch.searchingSheet.gameOn" label={tr("Movera Race game")} help={tr("Off: the game card is not shown.")} on={sheet.gameOn} disabled={disabled} onToggle={(gameOn) => save({ ...sheet, gameOn })} />
      <Row info="dispatch.searchingSheet.popupImage" label={tr("Popup image")} help={tr("The picture behind the faster pickup popup. Remove = the built-in clock picture.")}>
        <ImageField value={sheet.popupImage} label={tr("Popup image")} disabled={disabled} onChange={(popupImage) => save({ ...sheet, popupImage })} />
      </Row>
      {sheet.cards.map((card, index) => (
        <div key={card.id} className="dx-subcard" data-testid={`searching-card-${card.id}`}>
          <Row info="dispatch.searchingSheet.cardOn" label={trx(NAMES[card.id])} help={tr("Off: this card is not shown.")} on={card.on} disabled={disabled} onToggle={(on) => setCard(index, { on })}>
            <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" aria-label={tr("Move up")} title={tr("Move up")} disabled={disabled || index === 0} onClick={() => save(moveCard(sheet, index, -1))}><ArrowUp size={14} aria-hidden="true" /></button>
            <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" aria-label={tr("Move down")} title={tr("Move down")} disabled={disabled || index === sheet.cards.length - 1} onClick={() => save(moveCard(sheet, index, 1))}><ArrowDown size={14} aria-hidden="true" /></button>
          </Row>
          <Row info="dispatch.searchingSheet.cardImage" label={tr("Card image")}>
            <ImageField value={card.image} label={tr("Card image")} disabled={disabled} onChange={(image) => setCard(index, { image })} />
          </Row>
          {LANGS.map(([lang, name]) => (
            <Row key={lang} info="dispatch.searchingSheet.cardTexts" label={tr("Texts ({0})", [name])}>
              <input aria-label={tr("Title ({0})", [name])} value={card.title[lang]} maxLength={CARD_TEXT_MAX.title} disabled={disabled} onChange={(e) => setText(index, "title", lang, e.target.value)} />
              <input aria-label={tr("Text ({0})", [name])} value={card.text[lang]} maxLength={CARD_TEXT_MAX.text} disabled={disabled} onChange={(e) => setText(index, "text", lang, e.target.value)} />
              <input aria-label={tr("Button ({0})", [name])} value={card.button[lang]} maxLength={CARD_TEXT_MAX.button} disabled={disabled} onChange={(e) => setText(index, "button", lang, e.target.value)} />
            </Row>
          ))}
        </div>
      ))}
    </Card>
  );
}
