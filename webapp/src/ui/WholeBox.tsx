import { useState } from "react";
import { useNumberText } from "../pricing/useNumberText";
import { trSentences } from "../i18n";

type Props = {
  /** NaN = the box is empty: the page's own rule then says what is missing. */
  value: number;
  /** The box's name, translated; it stays the box's whole name when the message stands in the same label. */
  label: string;
  disabled?: boolean;
  /** The digits the box is made for, where the page does not give its width. */
  size?: number;
  /** What the page's own rule says about the number in the box, translated; it stands under the box. */
  wrong?: string | null;
  "data-command"?: string;
  onChange: (value: number) => void;
  /** Leaving the box with a number that is not asked again. */
  onDone?: (value: number) => void;
};

/**
 * A plain box for a whole number, read by us and not by the browser's own number box, which reads a comma by the
 * language of the browser. Digits only; any other text stays to be read, and the page's button waits (ui/fieldErrors).
 */
export function WholeBox({ value, label, disabled, size, wrong, "data-command": command, onChange, onDone }: Props) {
  const typed = useNumberText({ value: Number.isFinite(value) ? value : null, label, decimals: 0, disabled, onChange: (next) => onChange(next ?? Number.NaN) });
  const said = typed.refused ? trSentences(typed.refused) : wrong;
  return (
    <>
      <input
        {...typed.box}
        size={size}
        aria-label={label}
        data-command={command}
        aria-invalid={said ? true : undefined}
        aria-describedby={said ? typed.errorId : undefined}
        onBlur={onDone ? () => { if (!typed.refused) onDone(value); } : undefined}
      />
      {said ? <small id={typed.errorId} className="num-field-error" role="status">{said}</small> : null}
    </>
  );
}

/** The same box where leaving it saves at once: a text that is asked again is not saved. `onSave` checks the limits. */
export function WholeBoxOnBlur({ value, label, disabled, "data-command": command, onSave }: { value: number; label: string; disabled?: boolean; "data-command": string; onSave: (value: number) => void }) {
  const [draft, setDraft] = useState(value);
  return <WholeBox value={draft} label={label} disabled={disabled} data-command={command} onChange={setDraft} onDone={onSave} />;
}
