import { useState } from "react";
import { tr, trx } from "../../i18n";
import { CARD_RULES, cardProblems, promotionRefusalText, type CardFields, type PromotionCard } from "../../api/promotions.ts";
import { Field } from "./fields.tsx";

/**
 * Owner addition (Home card): upload one card picture. PNG or WebP, exactly 360 x 300 pixels (120 x 100 pt at 3x), at
 * most 400 KB, a name, and a description (alt text) in Swedish, English and French. The file is checked here, in the
 * browser, before it is sent (type, pixel size, byte size); the server checks again and its answer is shown in plain words.
 */
export type CardUploader = (file: File, fields: CardFields) => Promise<PromotionCard>;
const EMPTY: CardFields = { name: "", alt: { sv: "", en: "", fr: "" } };
const LANG_LABEL = { sv: "Swedish", en: "English", fr: "French" } as const;

export function CardUpload({ upload, onUploaded, disabled }: { upload: CardUploader; onUploaded: (card: PromotionCard) => void; disabled?: boolean }) {
  const [file, setFile] = useState<{ file: File; bytes: Uint8Array } | null>(null);
  const [fields, setFields] = useState<CardFields>(EMPTY);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [inputKey, setInputKey] = useState(0);
  const problems = cardProblems(file ? { bytes: file.bytes, type: file.file.type || undefined } : null, fields);
  // The picture's own problems show as soon as a file is chosen; the name and descriptions after the first try.
  const shown = problems.filter((p) => (p.startsWith("card_image") ? file !== null || tried : tried));

  async function choose(next: File | undefined) {
    setFailure("");
    setFile(next ? { file: next, bytes: new Uint8Array(await next.arrayBuffer()) } : null);
  }
  async function send() {
    setTried(true);
    if (!file || problems.length || busy) return;
    setBusy(true);
    setFailure("");
    try {
      const card = await upload(file.file, fields);
      setFile(null);
      setFields(EMPTY);
      setTried(false);
      setInputKey((k) => k + 1);
      onUploaded(card);
    } catch (error) {
      setFailure(promotionRefusalText(error));
    } finally {
      setBusy(false);
    }
  }
  const langs = ["sv", "en", "fr"] as const;
  return (
    <div className="pc-upload" data-testid="card-upload">
      <b className="pf-label">{tr("Upload a new card")}</b>
      <Field label={tr("Picture")} hint={tr("PNG or WebP, exactly {0} × {1} pixels, at most {2} KB.", [CARD_RULES.width, CARD_RULES.height, CARD_RULES.maxBytes / 1024])}>
        <input key={inputKey} type="file" accept="image/png,image/webp" disabled={disabled || busy} onChange={(e) => void choose(e.target.files?.[0])} />
      </Field>
      <Field label={tr("Card name")}>
        <input value={fields.name} maxLength={60} disabled={disabled || busy} onChange={(e) => setFields({ ...fields, name: e.target.value })} />
      </Field>
      <fieldset className="pf-langs">
        <legend className="pf-label">{tr("What the picture shows (read aloud to riders who cannot see it)")}</legend>
        {langs.map((lang) => (
          <Field key={lang} label={trx(LANG_LABEL[lang])}>
            <input value={fields.alt[lang]} maxLength={120} disabled={disabled || busy} onChange={(e) => setFields({ ...fields, alt: { ...fields.alt, [lang]: e.target.value } })} />
          </Field>
        ))}
      </fieldset>
      {shown.length || failure ? (
        <ul className="pf-error" role="alert">
          {shown.map((reason) => <li key={reason}>{promotionRefusalText({ reason })}</li>)}
          {failure ? <li>{failure}</li> : null}
        </ul>
      ) : null}
      <button data-command="admin.riders.promoEdit" type="button" className="pf-button" disabled={disabled || busy} onClick={() => void send()}>{busy ? tr("Saving.") : tr("Upload card")}</button>
    </div>
  );
}
