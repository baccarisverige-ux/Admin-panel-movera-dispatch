import { useEffect, useId, useState } from "react";
import { useFieldErrorReport } from "../ui/fieldErrors";
import { numberInputError, parseNumberInput, RATE_DECIMALS } from "./numberInput";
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
  /** A whole number: digits only, so "10,000" is asked again and not read as 10. */
  whole?: boolean;
  /** The most decimals that can be typed; a box that is no money and no whole number has two without saying so. */
  decimals?: number;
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

/** An amount whose box does not say its country keeps what it took: its currency can have three decimals. */
const CURRENCY_UNITS = new Set(["kr", "€", "DT", "SEK", "EUR", "TND"]);

/** The most decimals a box takes: "1,500" km is asked again and not read as 1.5. */
export function boxDecimals({ whole, money, decimals, unit }: Pick<Props, "whole" | "money" | "decimals" | "unit">): number | undefined {
  if (whole) return 0;
  if (money) return moneyDecimals(money);
  return decimals ?? (unit && CURRENCY_UNITS.has(unit) ? undefined : RATE_DECIMALS);
}

/**
 * A number box that lets people type "12," or "0." without the value jumping, with its unit inside.
 * Text that is not a number or is outside min/max is kept as typed and marked invalid with a message; it is
 * never changed silently, and the draft goes back to the published value (putBack.ts) until the text is fixed.
 */
export function NumberField({ value, was, box, onChange, label, unit, money, whole = false, decimals: most, step = 1, min = 0, max, disabled = false, changed = false, invalid = false, title, className, id, info }: Props) {
  const [text, setText] = useState(String(value));
  const errorId = useId();
  const report = useFieldErrorReport();
  const putBack = usePutBack(value, box ?? label);
  useEffect(() => {
    if (putBack.isPutBack(value)) return;
    setText((current) => (Number(current.replace(",", ".")) === value ? current : String(value)));
  }, [value, putBack]);
  const decimals = boxDecimals({ whole, money, decimals: most, unit });
  // The value that is there already is only held to the limits, also when it has more decimals than can be typed today.
  const problem = (typed: string) => numberInputError(typed, min, max, unit, !money && typed === String(value) ? undefined : decimals);
  const error = disabled ? null : problem(text);
  useEffect(() => {
    report?.(errorId, error ? `${label}: ${error}` : null);
  }, [report, errorId, error, label]);
  useEffect(() => () => report?.(errorId, null), [report, errorId]);
  return (
    <>
      <span className={["num-field", changed ? "changed" : "", invalid || error ? "invalid" : "", className ?? ""].filter(Boolean).join(" ")} title={title}>
        <input
          type="text"
          inputMode={whole ? "numeric" : "decimal"}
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
            if (!problem(next)) {
              putBack.take(value, parseNumberInput(next));
              onChange(parseNumberInput(next));
              return;
            }
            const back = putBack.refuse(value, was ?? undefined);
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
