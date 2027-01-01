import { PutBackScope, usePutBackMemory } from "../../pricing/usePutBack";
import { useMemo, useState } from "react";
import { tr, trx } from "../../i18n";
import type { Market } from "../../markets/markets.ts";
import type { PromotionStatus } from "../../api/promotions.ts";
import { FORM_STEPS, saveProblems, startProblems, type PromotionDraft, type StepId } from "./model.ts";
import { promoCan, type PromoRole } from "./roles.ts";
import { StepDates, StepDiscount, StepLimits, StepName, StepWho, type StepProps } from "./Steps.tsx";
import { StepLook } from "./StepLook.tsx";
import { StepCode } from "./StepCode.tsx";
import { StepCard, type CardTools } from "./StepCard.tsx";
import { HomeDesignsStep } from "./HomeDesignsStep.tsx";
import { ReviewStep } from "./ReviewStep.tsx";
import { PhonePreview } from "./PhonePreview.tsx";
import { FIXTURE_GROUPS } from "./fixtures.ts";
import { OverlapPanel } from "./OverlapPanel.tsx";
import type { PromotionOverlap } from "../../api/promotionOverlap.ts";
import { FieldErrorScope, useFieldErrors } from "../../ui/fieldErrors";
import "./promotionForm.css";
/**
 * Lane B job 2 a3 + b4: the promotion form, steps + Review, with the phone preview beside it. Mounted in Riders ›
 * Promotions (riders/promotions/PromotionsTab.tsx), which saves through /admin/promotions. Save / Start hand the draft
 * to the caller. `status`: a promotion that has started (running or paused) keeps who, discount, limits, the start date
 * and the Home card as they are (`locked`); an ended one is read only. `hidden`: steps the caller leaves out.
 */
type Props = {
  market: Market;
  initial: PromotionDraft;
  role: PromoRole;
  countryOn: boolean;
  usedCodes: readonly string[];
  onSaveDraft: (draft: PromotionDraft) => void;
  onStart: (draft: PromotionDraft) => void;
  initialStep?: StepId;
  status?: PromotionStatus;
  hidden?: readonly StepId[];
  rideTypes?: StepProps["rideTypes"];
  groups?: StepProps["groups"];
  riders?: StepProps["riders"];
  cards?: CardTools;
  busy?: boolean;
  /** The server's answer to the last save or start, in plain words. */
  failure?: string;
  onClose?: () => void;
  /**
   * Owner rule (one promotion per rider at a time): the other promotions holding this draft's riders now. A warning
   * only: Save and Start stay enabled; held riders join this promotion when the other one ends.
   */
  heldRidersOf?: (draft: PromotionDraft) => PromotionOverlap[];
  onOpenPromotion?: (promotionId: string) => void;
};
/** The step a problem belongs to (name and rider text are both step 1; the country switch shows on Review). */
function stepOfField(field: string): StepId {
  const head = field.split(".")[0]!;
  if (head === "riderText") return "name";
  if (head === "country") return "review";
  return (FORM_STEPS.find((s) => s.id === head)?.id ?? "review");
}
/** The step's name. "Look" alone is the heading of the view permissions on the team page (sv "Titta"); here it means the looks. */
const stepName = (step: { id: StepId; label: string }): string => (step.id === "look" ? tr("{0} Look", [""]).trim() : trx(step.label));
const DIGITS = { SEK: 2, EUR: 2, TND: 3 } as const;
const NO_CARDS: CardTools = { cards: [], src: () => "" };
export function PromotionForm({ market, initial, role, countryOn, usedCodes, onSaveDraft, onStart, initialStep = "name", status = "draft", hidden = [], rideTypes, groups, riders, cards = NO_CARDS, busy = false, failure = "", onClose, heldRidersOf, onOpenPromotion }: Props) {
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState<StepId>(initialStep);
  const [tried, setTried] = useState(false);
  const steps = useMemo(() => FORM_STEPS.filter((s) => !hidden.includes(s.id)), [hidden]);
  const locked = status === "running" || status === "paused";
  const ended = status === "ended";
  const save = useMemo(() => saveProblems(draft), [draft]);
  const start = useMemo(() => startProblems(draft, { countryOn }), [draft, countryOn]);
  // A draft shows what blocks Start; a promotion that has started only what blocks saving its changes.
  const shown = status === "draft" ? start : save;
  const index = steps.findIndex((s) => s.id === step);
  const props: StepProps = {
    draft,
    set: (patch) => setDraft((d) => ({ ...d, ...patch })),
    problems: tried ? shown : [],
    digits: DIGITS[market.currency],
    can: (action) => !ended && promoCan(role, action),
    locked,
    rideTypes,
    groups,
    riders,
  };
  // A warning, never a block: the server's held-riders answer for the saved audience, or the preview from the list.
  const held = useMemo(() => heldRidersOf?.(draft) ?? [], [heldRidersOf, draft]);
  const heldPanel = <OverlapPanel overlaps={held} riders={riders} onOpen={onOpenPromotion} />;
  const done = (id: StepId) => !shown.some((p) => stepOfField(p.field) === id);
  // A money box that is asked again keeps Save waiting; its own line says why (Start stands on Review, where no box is open).
  const fieldErrors = useFieldErrors();
  // The form is left when it is saved: a refused amount goes back to the one it was opened with.
  const memory = usePutBackMemory("promotion", false);
  const canSave = !ended && !busy && (promoCan(role, "saveDraft") || promoCan(role, "editColours"));
  const canStart = status === "draft" && !busy && promoCan(role, "start") && start.length === 0;
  const title = draft.name.en || draft.name.sv || draft.name.fr;
  return (
    <section className="pf-card" data-testid="promotion-form">
      <h2>{draft.id ? tr("Edit promotion: {0}", [title]) : tr("New promotion: {0}", [title || "…"])}</h2>
      {locked ? <p className="pf-note" data-testid="promotion-locked">{tr("This promotion has started. Only the name, the text, the end date, the colours and the Home screen can change. The budget has its own button.")}</p> : null}
      {ended ? <p className="pf-note">{tr("This promotion has ended. It cannot be changed.")}</p> : null}
      <nav className="pf-steps" aria-label={tr("Steps")}>
        {steps.map((s, at) => (
          <button data-command="admin.promo.view" key={s.id} type="button" aria-current={s.id === step ? "step" : undefined} className={s.id === step ? "pf-step now" : done(s.id) ? "pf-step done" : "pf-step"} onClick={() => setStep(s.id)}>
            {s.id === "review" ? stepName(s) : `${at + 1} ${stepName(s)}`}
          </button>
        ))}
      </nav>
      <div className="pf-body">
        <div className="pf-main">
          <FieldErrorScope value={fieldErrors.report}><PutBackScope value={memory}>
          {step === "name" ? <StepName {...props} /> : null}
          {step === "who" ? <StepWho {...props} /> : null}
          {step === "discount" ? <StepDiscount {...props} /> : null}
          {step === "limits" ? <StepLimits {...props} /> : null}
          {step === "dates" ? <StepDates {...props} /> : null}
          {step === "look" ? <StepLook {...props} /> : null}
          {step === "card" ? <StepCard {...props} tools={cards} /> : null}
          {step === "code" ? <StepCode {...props} usedCodes={usedCodes} /> : null}
          {step === "home" ? <HomeDesignsStep {...props} /> : null}
          {step === "review" ? <ReviewStep draft={draft} country={market.id} groups={groups ?? FIXTURE_GROUPS} rideTypes={rideTypes} hidden={hidden} /> : null}
          </PutBackScope></FieldErrorScope>
          {step === "who" || step === "review" ? heldPanel : null}
          {(tried || step === "review") && shown.length > 0 ? <ul className="pf-error">{shown.map((p) => <li key={p.field}>{trx(p.message)}</li>)}</ul> : null}
          {failure ? <p className="pf-error" role="alert" data-testid="promotion-failure">{failure}</p> : null}
          <div className="pf-actions">
            {onClose ? <button data-command="admin.promo.view" type="button" className="pf-button" onClick={onClose}>{tr("Back to the list")}</button> : null}
            <button data-command="admin.promo.view" type="button" className="pf-button" disabled={index === 0} onClick={() => setStep(steps[index - 1]!.id)}>{tr("Back")}</button>
            {step !== "review" ? <button data-command="admin.promo.view" type="button" className="pf-button primary" onClick={() => setStep(steps[index + 1]!.id)}>{tr("Next: {0}", [stepName(steps[index + 1]!)])}</button> : null}
            <button data-command="admin.riders.promoCreate" type="button" className="pf-button" disabled={!canSave || fieldErrors.first !== null} onClick={() => { setTried(true); if (save.length === 0) onSaveDraft(draft); }}>{busy ? tr("Saving.") : status === "draft" ? tr("Save draft") : tr("Save changes")}</button>
            {step === "review" && status === "draft" ? (
              <button data-command="admin.riders.promoToggle" type="button" className="pf-button primary" disabled={!canStart} onClick={() => { setTried(true); if (canStart) onStart(draft); }}>
                {countryOn ? tr("Start promotion") : tr("Start promotion (country is off)")}
              </button>
            ) : null}
          </div>
        </div>
        {step === "card" ? null : <PhonePreview draft={draft} country={market.id} sampleFareMinor={{ SE: 18_900, FR: 1_890, TN: 18_900 }[market.id]} />}
      </div>
    </section>
  );
}
