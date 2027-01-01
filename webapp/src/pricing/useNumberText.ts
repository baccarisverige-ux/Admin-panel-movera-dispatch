import { useEffect, useId, useState } from "react";
import { useFieldErrorReport } from "../ui/fieldErrors";
import { numberInputError, parseNumberInput, RATE_DECIMALS } from "./numberInput";
import { usePutBack } from "./usePutBack";

type Options = { value: number | null; label: string; decimals?: number; disabled?: boolean; onChange: (value: number | null) => void };

/**
 * A number box that may be empty (null): a text box that we read ourselves, and not the browser's number box, which
 * reads a comma by the language of the browser ("6,5" became 65). `decimals`: two when not said, 0 = a whole number. A refused text stays to
 * be read, the draft goes back to the value from before it, and the page's Save waits.
 */
export function useNumberText({ value, label, decimals = RATE_DECIMALS, disabled, onChange }: Options) {
  const shown = value === null ? "" : String(value);
  const [text, setText] = useState(shown);
  const putBack = usePutBack(value, label);
  const errorId = useId();
  const report = useFieldErrorReport();
  // The saved value itself is never refused, also when it has more decimals than can be typed today.
  const problem = (typed: string) => (typed.trim() === "" || typed === shown ? null : numberInputError(typed, 0, undefined, undefined, decimals));
  useEffect(() => {
    if (putBack.isPutBack(value)) return;
    setText((current) => ((current.trim() === "" ? null : parseNumberInput(current)) === value ? current : shown));
  }, [value, shown, putBack]);
  const refused = disabled ? null : problem(text);
  useEffect(() => {
    report?.(errorId, refused ? `${label}: ${refused}` : null);
    return () => report?.(errorId, null);
  }, [report, errorId, refused, label]);
  return {
    errorId,
    refused,
    box: {
      type: "text" as const,
      inputMode: decimals === 0 ? "numeric" as const : "decimal" as const,
      value: text,
      disabled,
      "aria-invalid": refused ? true : undefined,
      onFocus: () => putBack.start(value),
      onChange: (event: { target: { value: string } }) => {
        const next = event.target.value;
        setText(next);
        if (problem(next)) {
          const back = putBack.refuse(value);
          if (back) onChange(back.value);
          return;
        }
        const good = next.trim() === "" ? null : parseNumberInput(next);
        putBack.take(value, good);
        onChange(good);
      },
    },
  };
}
