import { currentLanguage, tr } from "../../i18n";
import type { PromotionCard } from "../../api/promotions.ts";
import { CardPhonePreview } from "./CardPhonePreview.tsx";
import { CardUpload, type CardUploader } from "./CardUpload.tsx";
import { problemOf } from "./fields.tsx";
import type { StepProps } from "./Steps.tsx";

/**
 * Step "Home card" (owner addition, required): pick the picture shown inside the promotion tab on the rider's Home,
 * from the card library, or upload a new one right here. The promotion's audience (step 2 Who) decides who sees it.
 */
export type CardTools = { cards: readonly PromotionCard[]; src: (card: PromotionCard) => string; upload?: CardUploader; onUploaded?: (card: PromotionCard) => void };
export function StepCard({ draft, set, problems, can, locked, tools }: StepProps & { tools: CardTools }) {
  const off = !can("saveDraft") || Boolean(locked);
  const lang = (["sv", "en", "fr"].includes(currentLanguage()) ? currentLanguage() : "en") as "sv" | "en" | "fr";
  const chosen = tools.cards.find((c) => c.cardId === draft.cardId) ?? null;
  // Archived cards are not offered; the one this promotion already has stays in the list.
  const offered = tools.cards.filter((c) => !c.archived || c.cardId === draft.cardId);
  const problem = problemOf(problems, "card.cardId");
  return (
    <div className="pc-step">
      <div className="pc-step-main">
        <p className="pf-note">{tr("The picture inside the promotion tab on the rider's Home. Who sees it: the riders chosen in step 2 (Who). Nobody else.")}</p>
        <div className="pc-grid" role="radiogroup" aria-label={tr("Home card")}>
          {offered.map((card) => (
            <button data-command="admin.riders.promoEdit" key={card.cardId} type="button" role="radio" aria-checked={card.cardId === draft.cardId} disabled={off} className={card.cardId === draft.cardId ? "pc-card on" : "pc-card"} onClick={() => set({ cardId: card.cardId })}>
              <img src={tools.src(card)} alt={card.alt[lang]} width={120} height={100} />
              <span>{card.name}{card.builtIn ? ` · ${tr("ready-made")}` : ""}{card.archived ? ` · ${tr("archived")}` : ""}</span>
            </button>
          ))}
        </div>
        {problem ? <p className="pf-error" role="alert">{tr("Choose a Home card.")}</p> : null}
        {locked ? <p className="pf-note">{tr("The Home card cannot change after the promotion has started.")}</p> : null}
        {tools.upload && !off ? <CardUpload upload={tools.upload} onUploaded={(card) => { tools.onUploaded?.(card); set({ cardId: card.cardId }); }} /> : null}
      </div>
      <CardPhonePreview src={chosen ? tools.src(chosen) : null} alt={chosen?.alt[lang] ?? ""} mode="play" />
    </div>
  );
}
