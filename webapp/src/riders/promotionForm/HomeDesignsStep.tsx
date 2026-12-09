import { tr } from "../../i18n";
import { FIXTURE_MEDIA } from "./fixtures.ts";
import { Field, ThreeLanguages } from "./fields.tsx";
import type { HomeDesign } from "./designs.ts";
import type { StepProps } from "./Steps.tsx";

/**
 * Step 8 Home screen (P13): main switch "Show on Home" + each design on / off (they rotate). Pictures and videos come
 * from the Home cards uploader (Fable fix 2): here a fixture media picker, the real uploader in b7. Each design has a
 * description in sv, en and fr.
 */
export function HomeDesignsStep({ draft, set, problems, can }: StepProps) {
  const off = !can("saveDraft");
  const home = draft.home;
  const patch = (index: number, change: Partial<HomeDesign>) => set({ home: { ...home, designs: home.designs.map((d, i) => (i === index ? { ...d, ...change } : d)) } });
  const add = () => set({ home: { ...home, designs: [...home.designs, { id: `d${home.designs.length + 1}`, mediaId: "", on: true, description: { en: "", sv: "", fr: "" } }] } });
  return (
    <>
      <label className="pf-switch">
        <input type="checkbox" role="switch" checked={home.show} disabled={off} onChange={(e) => set({ home: { ...home, show: e.target.checked } })} />
        <span>{tr("Show on Home")}</span>
        <span className="pf-hint">{tr("Takes the Plan ahead place on Home only while this promotion is on for the rider.")}</span>
      </label>
      {home.designs.map((design, index) => (
        <div key={design.id} className="pf-design">
          <label className="pf-switch">
            <input type="checkbox" role="switch" checked={design.on} disabled={off} onChange={(e) => patch(index, { on: e.target.checked })} />
            <span>{tr("Design {0}", [index + 1])}</span>
          </label>
          <Field label={tr("Picture or video")} problem={problems.find((p) => p.field === `home.designs.${index}.mediaId`)}>
            <select value={design.mediaId} disabled={off} onChange={(e) => patch(index, { mediaId: e.target.value })}>
              <option value="">{tr("Choose from Home cards uploads")}</option>
              {FIXTURE_MEDIA.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          <ThreeLanguages label={tr("Description")} field={`home.designs.${index}.description`} value={design.description} onChange={(description) => patch(index, { description })} problems={problems} disabled={off} />
        </div>
      ))}
      <button data-command="admin.riders.promoEdit" type="button" className="pf-button" disabled={off} onClick={add}>{tr("Add a design")}</button>
    </>
  );
}
