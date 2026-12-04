import { CircleDot } from "lucide-react";
import { Card, Row } from "./fields";
import type { ZoneDispatch } from "./rules";
import { BUSY_TEXT_MAX, busyLabelDraft, busyTextOnBlur, type BusyLabel, type BusyLang } from "./busyLabel";
import { tr } from "../i18n";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean };
const LANGS = [["sv", "Svenska"], ["fr", "Français"], ["en", "English"]] as const;

/**
 * v0.18.200 (owner 2026-12-03 "Busy but still can book", "V1 grey Busy pill"; contract.json#busyCategory.admin):
 * Dispatch › Safety "Busy on Choose your ride", the rider document's busyLabel.
 */
export function BusyLabelCard({ zone, onChange, disabled }: Props) {
  // Fable 2026-12-03: the raw draft while typing (a cleared field stays empty); the default comes back on blur / save.
  const label = busyLabelDraft(zone.busyLabel);
  const save = (next: BusyLabel) => onChange({ ...zone, busyLabel: next });
  const setText = (lang: keyof BusyLang, value: string) => save({ ...label, text: { ...label.text, [lang]: value.slice(0, BUSY_TEXT_MAX) } });
  return (
    <Card title={tr("Busy on Choose your ride")} tone="blue" icon={<CircleDot size={18} />} help={tr("A category with no free driver right now shows a small grey pill where the time was. The rider can still choose and book it.")}>
      <Row info="dispatch.busyLabel.on" label={tr("Show Busy on Choose your ride")} help={tr("Off: no pill; the row looks as before.")} on={label.on} disabled={disabled} onToggle={(on) => save({ ...label, on })} />
      {LANGS.map(([lang, name]) => (
        <Row key={lang} info="dispatch.busyLabel.text" label={tr("Busy text ({0})", [name])}>
          <input aria-label={tr("Busy text ({0})", [name])} value={label.text[lang]} maxLength={BUSY_TEXT_MAX} disabled={disabled} onChange={(e) => setText(lang, e.target.value)} onBlur={(e) => { const fixed = busyTextOnBlur(lang, e.target.value); if (fixed !== e.target.value) setText(lang, fixed); }} />
        </Row>
      ))}
    </Card>
  );
}
