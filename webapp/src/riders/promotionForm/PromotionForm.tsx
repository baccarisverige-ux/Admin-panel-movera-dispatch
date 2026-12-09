import { useMemo, useState } from "react";
import { tr, trx } from "../../i18n";
import type { Market } from "../../markets/markets.ts";
import { FORM_STEPS, saveProblems, startProblems, type PromotionDraft, type StepId } from "./model.ts";
import { promoCan, type PromoRole } from "./roles.ts";
import { StepDates, StepDiscount, StepLimits, StepName, StepWho, type StepProps } from "./Steps.tsx";
import { StepLook } from "./StepLook.tsx";
import { StepCode } from "./StepCode.tsx";
import { HomeDesignsStep } from "./HomeDesignsStep.tsx";
import { ReviewStep } from "./ReviewStep.tsx";
import { PhonePreview } from "./PhonePreview.tsx";
import "./promotionForm.css";

/**
 * Lane B job 2 a3: the promotion form, steps 1-8 + Review, with the phone preview beside it. NOT mounted (b4 adds the
 * tab line in RidersPromotionsPage after job 1 #435). Save / Start hand the draft to the caller, which writes the
 * audit line (roles.ts auditEntry) and calls the engine routes once they exist (b2).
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
};

/** The step a problem belongs to (name and rider text are both step 1; the country switch shows on Review). */
function stepOfField(field: string): StepId {
  const head = field.split(".")[0]!;
  if (head === "riderText") return "name";
  if (head === "country") return "review";
  return (FORM_STEPS.find((s) => s.id === head)?.id ?? "review");
}

const DIGITS = { SEK: 2, EUR: 2, TND: 3 } as const;

export function PromotionForm({ market, initial, role, countryOn, usedCodes, onSaveDraft, onStart, initialStep = "name" }: Props) {
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState<StepId>(initialStep);
  const [tried, setTried] = useState(false);
  const save = useMemo(() => saveProblems(draft), [draft]);
  const start = useMemo(() => startProblems(draft, { countryOn }), [draft, countryOn]);
  const index = FORM_STEPS.findIndex((s) => s.id === step);
  const props: StepProps = {
    draft,
    set: (patch) => setDraft((d) => ({ ...d, ...patch })),
    problems: tried ? start : [],
    digits: DIGITS[market.currency],
    can: (action) => promoCan(role, action),
  };
  const done = (id: StepId) => !start.some((p) => stepOfField(p.field) === id);
  const canStart = promoCan(role, "start") && start.length === 0;
  return (
    <section className="pf-card">
      <h2>{draft.id ? tr("Edit promotion: {0}", [draft.name.en]) : tr("New promotion: {0}", [draft.name.en || "…"])}</h2>
      <nav className="pf-steps" aria-label={tr("Steps")}>
        {FORM_STEPS.map((s) => (
          <button data-command="admin.promo.view" key={s.id} type="button" aria-current={s.id === step ? "step" : undefined} className={s.id === step ? "pf-step now" : done(s.id) ? "pf-step done" : "pf-step"} onClick={() => setStep(s.id)}>
            {s.id === "review" ? trx(s.label) : `${s.number} ${trx(s.label)}`}
          </button>
        ))}
      </nav>
      <div className="pf-body">
        <div className="pf-main">
          {step === "name" ? <StepName {...props} /> : null}
          {step === "who" ? <StepWho {...props} /> : null}
          {step === "discount" ? <StepDiscount {...props} /> : null}
          {step === "limits" ? <StepLimits {...props} /> : null}
          {step === "dates" ? <StepDates {...props} /> : null}
          {step === "look" ? <StepLook {...props} /> : null}
          {step === "code" ? <StepCode {...props} usedCodes={usedCodes} /> : null}
          {step === "home" ? <HomeDesignsStep {...props} /> : null}
          {step === "review" ? <ReviewStep draft={draft} country={market.id} /> : null}
          {(tried || step === "review") && start.length > 0 ? <ul className="pf-error">{start.map((p) => <li key={p.field}>{trx(p.message)}</li>)}</ul> : null}
          <div className="pf-actions">
            <button data-command="admin.promo.view" type="button" className="pf-button" disabled={index === 0} onClick={() => setStep(FORM_STEPS[index - 1]!.id)}>{tr("Back")}</button>
            {step !== "review" ? <button data-command="admin.promo.view" type="button" className="pf-button primary" onClick={() => setStep(FORM_STEPS[index + 1]!.id)}>{tr("Next: {0}", [trx(FORM_STEPS[index + 1]!.label)])}</button> : null}
            <button data-command="admin.riders.promoCreate" type="button" className="pf-button" disabled={!promoCan(role, "saveDraft")} onClick={() => { setTried(true); if (save.length === 0) onSaveDraft(draft); }}>{tr("Save draft")}</button>
            {step === "review" ? (
              <button data-command="admin.riders.promoToggle" type="button" className="pf-button primary" disabled={!canStart} onClick={() => { setTried(true); if (canStart) onStart(draft); }}>
                {countryOn ? tr("Start promotion") : tr("Start promotion (country is off)")}
              </button>
            ) : null}
          </div>
        </div>
        <PhonePreview draft={draft} country={market.id} sampleFareMinor={{ SE: 18_900, FR: 1_890, TN: 18_900 }[market.id]} />
      </div>
    </section>
  );
}
