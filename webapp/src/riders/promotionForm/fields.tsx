import { useEffect, useId, useState, type ReactNode } from "react";
import { numberInputError, parseNumberInput } from "../../pricing/numberInput";
import { useNumberText } from "../../pricing/useNumberText";
import { usePutBack } from "../../pricing/usePutBack";
import { useFieldErrorReport } from "../../ui/fieldErrors";
import { trx } from "../../i18n";
import type { Languages, Problem } from "./model.ts";

/** Small shared pieces of the promotion form. */

export function Field({ label, problem, children, hint }: { label: string; problem?: Problem; children: ReactNode; hint?: string }) {
  return (
    <label className="pf-field">
      <span className="pf-label">{label}</span>
      {children}
      {hint ? <span className="pf-hint">{hint}</span> : null}
      {problem ? <span className="pf-error" role="alert">{trx(problem.message)}</span> : null}
    </label>
  );
}

export const problemOf = (problems: readonly Problem[], field: string) => problems.find((p) => p.field === field);

/** Major units typed by the admin, stored in minor units (2 decimals; 3 for the dinar). */
export function MoneyInput({ label, valueMinor, digits, onChange, problem, disabled }: { label: string; valueMinor: number | null; digits: number; onChange: (minor: number | null) => void; problem?: Problem; disabled?: boolean }) {
  const scale = 10 ** digits;
  const shown = valueMinor === null ? "" : String(valueMinor / scale);
  const [text, setText] = useState(shown);
  const putBack = usePutBack(valueMinor, label);
  useEffect(() => {
    if (putBack.isPutBack(valueMinor)) return;
    setText((current) => (current !== "" && Math.round(parseNumberInput(current) * scale) === valueMinor ? current : shown));
  }, [valueMinor, shown, scale, putBack]);
  // A text that is no amount in this currency is asked again, and the form is not saved while it stands there. A text box
  // and not the browser's number box: that one reads a comma by the language of the browser ("37,50" became 3750).
  const problemOfText = (typed: string) => (typed.trim() === "" ? null : numberInputError(typed, 0, undefined, undefined, digits));
  const errorId = useId();
  const report = useFieldErrorReport();
  const refused = disabled ? null : problemOfText(text);
  useEffect(() => {
    report?.(errorId, refused);
    return () => report?.(errorId, null);
  }, [report, errorId, refused]);
  return (
    <Field label={label} problem={refused ? { field: errorId, message: refused } : problem}>
      <input type="text" inputMode="decimal" disabled={disabled} value={text}
        onFocus={() => putBack.start(valueMinor)}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (problemOfText(next)) {
            const back = putBack.refuse(valueMinor);
            if (back) onChange(back.value);
            return;
          }
          const minor = next.trim() === "" ? null : Math.round(parseNumberInput(next) * scale);
          putBack.take(valueMinor, minor);
          onChange(minor);
        }} />
    </Field>
  );
}

export function NumberInput({ label, value, onChange, problem, disabled, suffix, whole }: { whole?: boolean; label: string; value: number | null; onChange: (n: number | null) => void; problem?: Problem; disabled?: boolean; suffix?: string }) {
  const { box, refused, errorId } = useNumberText({ value, label, decimals: whole ? 0 : undefined, disabled, onChange });
  return (
    <Field label={label} problem={refused ? { field: errorId, message: refused } : problem} hint={suffix}>
      <input {...box} />
    </Field>
  );
}

const LANG_LABEL = { sv: "Swedish", en: "English", fr: "French" } as const;

/** One text in the three languages (owner rule: every text riders read is in sv, en and fr). */
export function ThreeLanguages({ label, value, onChange, problems, field, disabled }: { label: string; value: Languages; onChange: (v: Languages) => void; problems: readonly Problem[]; field: string; disabled?: boolean }) {
  return (
    <fieldset className="pf-langs">
      <legend className="pf-label">{label}</legend>
      {(["sv", "en", "fr"] as const).map((lang) => (
        <Field key={lang} label={trx(LANG_LABEL[lang])} problem={problemOf(problems, `${field}.${lang}`)}>
          <input value={value[lang]} disabled={disabled} onChange={(e) => onChange({ ...value, [lang]: e.target.value })} />
        </Field>
      ))}
    </fieldset>
  );
}

export function Choice<T extends string>({ options, value, onChange, disabled }: { options: readonly { id: T; label: string; disabled?: boolean }[]; value: T; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="pf-choice" role="radiogroup">
      {options.map((o) => (
        <button data-command="admin.riders.promoEdit" key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? "pf-chip on" : "pf-chip"} disabled={disabled || o.disabled} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

