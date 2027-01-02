import { tr } from "../../i18n";
import { Choice, Field, NumberInput, problemOf } from "./fields.tsx";
import { codeProblems } from "./voucher.ts";
import type { VoucherCode } from "./voucher.ts";
import type { StepProps } from "./Steps.tsx";

/** Step 7 Code (a3v, mockup promo-admin-voucher-step-v2): one shared code, one code per rider, or no code (automatic). */
export function StepCode({ draft, set, problems, can, usedCodes }: StepProps & { usedCodes: readonly string[] }) {
  const code = draft.code;
  const off = !can("saveDraft");
  const choose = (type: VoucherCode["type"]) =>
    set({ code: type === "none" ? { type } : type === "shared" ? { type, code: "", perRider: 1, total: 100 } : { type, perRider: 1, total: 100 } });
  const live = code.type === "shared" && code.code ? codeProblems(code.code, usedCodes)[0] : undefined;
  return (
    <>
      <Field label={tr("Code type")}>
        <Choice value={code.type} onChange={choose} disabled={off} options={[
          { id: "shared", label: tr("One shared code") },
          { id: "perRider", label: tr("One code per rider") },
          { id: "none", label: tr("No code (automatic)") },
        ]} />
      </Field>
      {code.type === "shared" ? (
        <Field label={tr("Code")} hint={tr("4-16 letters or digits, capitals. Free: not used by another promotion.")} problem={live ?? problemOf(problems, "code.code")}>
          <input value={code.code} disabled={off} onChange={(e) => set({ code: { ...code, code: e.target.value.toUpperCase() } })} />
        </Field>
      ) : null}
      {code.type !== "none" ? (
        <div className="pf-grid">
          <NumberInput whole label={tr("Uses per rider")} value={code.perRider} disabled={off} onChange={(n) => set({ code: { ...code, perRider: n ?? 0 } })} problem={problemOf(problems, "code.perRider")} />
          <NumberInput whole label={tr("Uses in total")} value={code.total} disabled={off} onChange={(n) => set({ code: { ...code, total: n ?? 0 } })} problem={problemOf(problems, "code.total")} />
        </div>
      ) : null}
      <p className="pf-note">{tr("A code the rider types always wins over other promotions; one discount per ride.")}</p>
    </>
  );
}
