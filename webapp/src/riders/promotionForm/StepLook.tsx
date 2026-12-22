import { tr } from "../../i18n";
import { textColourOn } from "./contrast.ts";
import { Field } from "./fields.tsx";
import { LOOK_DEFAULTS } from "./model.ts";
import type { StepProps } from "./Steps.tsx";

/**
 * Step 6 Look (P11): band colour (default black) and price tag colour (default green #347F54), per promotion; the text
 * colour is picked automatically (>= 4.5:1). A plain colour input until the shared ColourPicker of job 1 is merged (b4).
 */
export function StepLook({ draft, set, can }: StepProps) {
  const off = !can("editColours") && !can("saveDraft");
  const colour = (key: "band" | "priceTag", label: string) => (
    <Field label={label} hint={tr("Text: {0}", [textColourOn(draft.look[key]) === "#FFFFFF" ? tr("white") : tr("black")])}>
      <span className="pf-colour">
        <input type="color" aria-label={label} disabled={off} value={draft.look[key]} onChange={(e) => set({ look: { ...draft.look, [key]: e.target.value.toUpperCase() } })} />
        <input value={draft.look[key]} readOnly aria-label={tr("Colour code")} />
      </span>
    </Field>
  );
  return (
    <div className="pf-grid">
      {colour("band", tr("Band colour"))}
      {colour("priceTag", tr("Price tag colour"))}
      <button data-command="admin.riders.promoEdit" type="button" className="pf-link" disabled={off} onClick={() => set({ look: { ...LOOK_DEFAULTS } })}>{tr("Back to default colours")}</button>
    </div>
  );
}
