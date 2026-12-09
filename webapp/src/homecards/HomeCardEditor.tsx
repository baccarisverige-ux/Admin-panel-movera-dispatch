import { useState } from "react";
import { ACTIONS, LANGS, LIMITS, inkFor, validateDraft, type CardDraft, type HomeCard, type Lang, type Localized } from "./model.ts";
import { ImageCropDialog } from "./ImageCropDialog.tsx";
import { HomeCardPhonePreview } from "./HomeCardPhonePreview.tsx";
import type { Labels } from "./labels.ts";

const empty = (): Localized => ({ sv: "", en: "", fr: "" });

/** New / edit a default card: texts and alt sv/en/fr, action from the fixed list, colour, picture with crop, live preview. */
export function HomeCardEditor({ card, t, lang, onCancel, onSave }: { card?: HomeCard; t: Labels; lang: Lang; onCancel: () => void; onSave: (d: CardDraft, picture: Blob | null) => Promise<void> }) {
  const kind = card?.kind ?? "default";
  const [d, setD] = useState<CardDraft>({
    on: card?.on ?? true, action: card?.action ?? "open_plan_ride", colour: card?.colour ?? "#30506E",
    title: card?.title ?? empty(), body: card?.body ?? empty(), button: card?.button ?? empty(), alt: card?.alt, hasImage: (card?.imageVersion ?? 0) > 0,
  });
  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | undefined>(card?.imageUrl);
  const [error, setError] = useState<string | null>(null);
  const draft: CardDraft = { ...d, hasImage: d.hasImage || !!picture };

  const setText = (field: "title" | "body" | "button" | "alt", l: Lang, v: string) => setD((x) => ({ ...x, [field]: { ...(x[field] ?? empty()), [l]: v } }));
  const save = async () => {
    const reason = validateDraft(draft, kind);
    setError(reason);
    if (reason === null) await onSave(draft, picture);
  };
  const textRow = (field: "title" | "body" | "button" | "alt", label: string) => (
    <fieldset style={{ border: 0, padding: 0, margin: "8px 0" }}>
      <legend style={{ fontWeight: 600 }}>{label} <small style={{ color: "#5B6470" }}>≤ {LIMITS[field]}</small></legend>
      {LANGS.map((l) => (
        <label key={l} style={{ display: "flex", gap: 8, alignItems: "center", margin: "4px 0" }}>
          <span style={{ width: 24 }}>{l}</span>
          <input aria-label={`${label} ${l}`} maxLength={LIMITS[field]} value={d[field]?.[l] ?? ""} onChange={(e) => setText(field, l, e.target.value)} style={{ flex: 1 }} />
        </label>
      ))}
    </fieldset>
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 280px", gap: 24, border: "1px solid #E3E6EB", borderRadius: 12, padding: 16, background: "#fff" }}>
      <div>
        {kind === "default" && <>{textRow("title", t.cardTitle)}{textRow("body", t.body)}{textRow("button", t.button)}</>}
        <label style={{ display: "block", margin: "8px 0" }}>{t.action}{" "}
          <select value={d.action} onChange={(e) => setD({ ...d, action: e.target.value })}>
            {ACTIONS.map((a) => <option key={a} value={a}>{t[a]}</option>)}
          </select>
        </label>
        <label style={{ display: "block", margin: "8px 0" }}>{t.colour}{" "}
          <input type="color" value={d.colour.toLowerCase()} onChange={(e) => setD({ ...d, colour: e.target.value.toUpperCase() })} /> <code>{d.colour}</code> <span aria-hidden style={{ display: "inline-block", width: 14, height: 14, verticalAlign: "middle", background: d.colour, border: `3px solid ${inkFor(d.colour)}`, borderRadius: 4 }} />
        </label>
        {kind === "default" && (
          <>
            <label style={{ display: "block", margin: "8px 0" }}>{t.picture}{" "}
              <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={t.choosePicture} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {file && <ImageCropDialog file={file} t={t} onPreview={setPreviewUrl} onCancel={() => { setFile(null); setPreviewUrl(card?.imageUrl); }} onUse={(b) => { setPicture(b); setFile(null); setD((x) => ({ ...x, alt: x.alt ?? empty() })); }} />}
            {(draft.hasImage || d.alt) && textRow("alt", t.alt)}
          </>
        )}
        {error && <p role="alert" style={{ color: "#B42318" }}>{t[error as keyof Labels]}</p>}
        <div style={{ display: "flex", gap: 8 }}>
          <button data-command="admin.confirm.cancel" type="button" onClick={onCancel}>{t.cancel}</button>
          <button data-command="admin.ui.configEdit" type="button" onClick={() => void save()}>{t.save}</button>
        </div>
      </div>
      <HomeCardPhonePreview cards={[{ kind, title: d.title, button: d.button, colour: d.colour, alt: d.alt }]} picture={previewUrl} lang={lang} bars={false} label={t.riderSees} />
    </div>
  );
}
