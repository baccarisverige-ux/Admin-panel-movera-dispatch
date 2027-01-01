import { useEffect, useId, useState } from "react";
import { useFieldErrorReport } from "../ui/fieldErrors";
import { numberInputError, parseNumberInput } from "./numberInput";
import { usePutBack } from "./usePutBack";
import { trSentences, trx } from "../i18n";
import { SettingInfo } from "../ui/SettingInfo";
import { moneyDecimals, type MarketId } from "../markets/markets";

type Props = {
  value: number;
  /** The published or saved amount: a refused text puts this one back in the draft. */
  was?: number | null;
  /** The box's own name in the page's memory, where its label stands at two settings. */
  box?: string;
  onChange: (value: number) => void;
  label: string;
  unit?: string;
  /** An amount of money in this country's currency: at most that currency's decimals. */
  money?: MarketId;
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  changed?: boolean;
  invalid?: boolean;
  title?: string;
  className?: string;
  /** The input's id, so a deep link can focus exactly this box. */
  id?: string;
  /** The id of this setting's text for the small "i" after the box (ui/SettingInfo.ts). */
  info?: string;
};

/**
 * A number box that lets people type "12," or "0." without the value jumping, with its unit inside.
 * Text that is not a number or is outside min/max is kept as typed and marked invalid with a message; it is
 * never changed silently, and the draft goes back to the published value (putBack.ts) until the text is fixed.
 */
export function NumberField({ value, was, box, onChange, label, unit, money, step = 1, min = 0, max, disabled = false, changed = false, invalid = false, title, className, id, info }: Props) {
  const [text, setText] = useState(String(value));
  const errorId = useId();
  const report = useFieldErrorReport();
  const putBack = usePutBack(value, box ?? label);
  useEffect(() => {
    if (putBack.isPutBack(value)) return;
    setText((current) => (Number(current.replace(",", ".")) === value ? current : String(value)));
  }, [value, putBack]);
  const decimals = money ? moneyDecimals(money) : undefined;
  const error = disabled ? null : numberInputError(text, min, max, unit, decimals);
  useEffect(() => {
    report?.(errorId, error ? `${label}: ${error}` : null);
  }, [report, errorId, error, label]);
  useEffect(() => () => report?.(errorId, null), [report, errorId]);
  return (
    <>
      <span className={["num-field", changed ? "changed" : "", invalid || error ? "invalid" : "", className ?? ""].filter(Boolean).join(" ")} title={title}>
        <input
          type="text"
          inputMode="decimal"
          id={id}
          aria-label={trx(label)}
          aria-invalid={invalid || Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
          value={text}
          disabled={disabled}
          // Inert on type="text" (the box checks the range itself, with a message); written so tests and tools can read the bounds.
          min={min}
          max={max}
          step={step}
          data-step={step}
          onFocus={() => putBack.start(value)}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            if (!numberInputError(next, min, max, unit, decimals)) {
              putBack.take(value, parseNumberInput(next));
              onChange(parseNumberInput(next));
              return;
            }
            const back = money || putBack.onPage ? putBack.refuse(value, was ?? undefined) : null;
            if (back) onChange(back.value);
          }}
          onBlur={() => {
            // Only an emptied box goes back to the value; anything else typed stays so its message can be read.
            if (text.trim() === "") setText(String(value));
          }}
        />
        {unit ? <i aria-hidden="true">{unit}</i> : null}
      </span>
      {info ? <SettingInfo id={info} label={trx(label)} /> : null}
      {error ? <small id={errorId} className="num-field-error" role="status">{trSentences(error)}</small> : null}
    </>
  );
}
