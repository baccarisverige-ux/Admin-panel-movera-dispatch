import { useEffect, useState } from "react";
import { currentLanguage, tr } from "../../i18n";
import { listCards, promotionRefusalText, updateCard, uploadCard, type PromotionCard, type PromotionsHttp } from "../../api/promotions.ts";
import { CardPhonePreview, type CardPreviewMode } from "../promotionForm/CardPhonePreview.tsx";
import { CardUpload } from "../promotionForm/CardUpload.tsx";
import "../promotionForm/promotionForm.css";
import "./promotions.css";

/**
 * Riders › Promotions › Cards (owner addition): the library of Home card pictures. The server has one ready-made
 * placeholder card; admins upload more (PNG or WebP, 360 x 300 px, at most 400 KB, a name and a description in three
 * languages). A card is never deleted, only archived (and can be brought back). The phone shows the chosen card as the
 * Home tab, open or tucked.
 */
export function CardsLibraryTab({ http, canEdit, src }: { http: PromotionsHttp; canEdit: boolean; src: (card: PromotionCard) => string }) {
  const [cards, setCards] = useState<PromotionCard[] | null>(null);
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState<CardPreviewMode>("open");
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const lang = (["sv", "en", "fr"].includes(currentLanguage()) ? currentLanguage() : "en") as "sv" | "en" | "fr";
  useEffect(() => {
    let alive = true;
    listCards(http, true)
      .then((list) => { if (alive) { setCards(list); setSelected((now) => now || list.find((c) => !c.archived)?.cardId || list[0]?.cardId || ""); } })
      .catch((error) => alive && setFailure(promotionRefusalText(error)));
    return () => { alive = false; };
  }, [http]);

  async function archive(card: PromotionCard, archived: boolean) {
    setFailure("");
    try {
      const saved = await updateCard(http, card, archived);
      setCards((list) => list?.map((c) => (c.cardId === saved.cardId ? saved : c)) ?? null);
      setNotice(archived ? tr("Card archived. Promotions that already use it keep it.") : tr("Card brought back."));
    } catch (error) {
      setFailure(promotionRefusalText(error));
    }
  }
  if (!cards) return <p role={failure ? "alert" : "status"}>{failure || tr("Loading…")}</p>;
  const chosen = cards.find((c) => c.cardId === selected) ?? null;
  return (
    <div className="pm-cards" data-testid="cards-library">
      <section className="pf-card">
        <h2>{tr("Home cards")}</h2>
        <p className="pf-note">{tr("Pictures for the promotion tab on the rider's Home. A promotion picks one card. Cards are never deleted, only archived.")}</p>
        <p role="status" className="pf-hint">{notice}</p>
        {failure ? <p className="pf-error" role="alert">{failure}</p> : null}
        <div className="pc-grid">
          {cards.map((card) => (
            <div key={card.cardId} className={card.cardId === selected ? "pc-card on" : "pc-card"} data-card={card.cardId}>
              <button data-command="admin.promo.view" type="button" className="pc-pick" aria-pressed={card.cardId === selected} onClick={() => setSelected(card.cardId)}>
                <img src={src(card)} alt={card.alt[lang]} width={120} height={100} />
              </button>
              <span><b>{card.name}</b>{card.builtIn ? ` · ${tr("ready-made")}` : ""}{card.archived ? ` · ${tr("archived")}` : ""}</span>
              <span className="pf-hint">{card.alt[lang]}</span>
              {canEdit && !card.builtIn ? (
                <button data-command="admin.riders.promoEdit" type="button" className="pf-link" onClick={() => void archive(card, !card.archived)}>{card.archived ? tr("Bring back") : tr("Archive card")}</button>
              ) : null}
            </div>
          ))}
        </div>
        {canEdit ? (
          <CardUpload upload={(file, fields) => uploadCard(http, file, fields, file.name)} onUploaded={(card) => { setCards((list) => [...(list ?? []), card]); setSelected(card.cardId); setNotice(tr("Card uploaded.")); }} />
        ) : <p className="pf-note">{tr("You can see the cards. Uploading needs the Promotions permission.")}</p>}
      </section>
      <aside className="pm-cards-side">
        <CardPhonePreview src={chosen ? src(chosen) : null} alt={chosen?.alt[lang] ?? ""} mode={mode} />
        <div className="pf-choice" role="radiogroup" aria-label={tr("Preview")}>
          {(["open", "tucked", "play"] as const).map((m) => (
            <button data-command="admin.promo.view" key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? "pf-chip on" : "pf-chip"} onClick={() => setMode(m)}>
              {m === "open" ? tr("Open card") : m === "tucked" ? tr("Tucked") : tr("Play")}
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
