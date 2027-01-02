import { RotateCcw } from "lucide-react";
import { Card, Num, Row } from "./fields";
import type { ZoneDispatch } from "./rules";
import { MAX_TRIES_MAX, MAX_TRIES_MIN, TRIES_PER_DAY_MAX, TRIES_PER_DAY_MIN, cardDebtRetryOf, clampTries } from "./cardDebtRetry";
import { tr } from "../i18n";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean };

/**
 * v0.18.228 (owner W1-W2 2026-12-15; contract.json#debtWallet.settings): Dispatch › Rides & stops "Card debt tries":
 * the zone's daily tries of an unpaid card ride on the same card (default on), tries per day (1-3, default 1) and max
 * tries (1-8, default 8). Published as the rider document's cardDebtRetry. Pay now and the next card ride still work
 * when it is off.
 */
export function CardDebtRetryCard({ zone, onChange, disabled }: Props) {
  const value = cardDebtRetryOf(zone.cardDebtRetry);
  const set = (next: Partial<typeof value>) => onChange({ ...zone, cardDebtRetry: { ...value, ...next } });
  return (
    <Card title={tr("Card debt tries")} tone="blue" icon={<RotateCcw size={18} />} help={tr("A card ride the card could not pay in full is tried again on the same card, off-session. After the max tries the rider pays it with Pay now or the next card ride. Movera credit always pays it first. It never blocks booking.")}>
      <Row info="dispatch.cardDebtRetry.enabled" label={tr("Try the card once a day")} help={tr("Off: no daily tries; the rider still pays with Pay now or the next card ride. Usual value: on.")} on={value.enabled} disabled={disabled} onToggle={(enabled) => set({ enabled })} />
      <Row info="dispatch.cardDebtRetry.triesPerDay" label={tr("Tries per day")} help={tr("1 to 3, usual value 1.")}>
        <Num whole label={tr("Tries per day")} value={value.triesPerDay} min={TRIES_PER_DAY_MIN} max={TRIES_PER_DAY_MAX} disabled={disabled || !value.enabled} onChange={(n) => set({ triesPerDay: clampTries(n, TRIES_PER_DAY_MIN, TRIES_PER_DAY_MAX, value.triesPerDay) })} />
      </Row>
      <Row info="dispatch.cardDebtRetry.maxTries" label={tr("Max tries")} help={tr("1 to 8, usual value 8. The full try at the end of the ride does not count.")}>
        <Num whole label={tr("Max tries")} value={value.maxTries} min={MAX_TRIES_MIN} max={MAX_TRIES_MAX} disabled={disabled || !value.enabled} onChange={(n) => set({ maxTries: clampTries(n, MAX_TRIES_MIN, MAX_TRIES_MAX, value.maxTries) })} />
      </Row>
    </Card>
  );
}
