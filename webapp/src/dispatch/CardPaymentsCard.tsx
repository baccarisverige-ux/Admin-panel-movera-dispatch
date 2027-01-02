import { CreditCard } from "lucide-react";
import { Card, Num, Row } from "./fields";
import type { ZoneDispatch } from "./rules";
import { CARD_ON_QUESTION, confirmCardOn, HOLD_PERCENT_MAX, HOLD_PERCENT_MIN, cardPaymentsOf, clampHoldPercent, isCashOnlyCountry } from "./cardPayments";
import { tr, trx } from "../i18n";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useLiveSessionMaybe } from "../live/LiveSessionContext";
import { loadTwoFactorSetting } from "../live/twoFactor";
import { CARD_TWO_FACTOR_LINK, cardTwoFactorNote } from "./cardTwoFactor";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean; country?: string };

/**
 * v0.18.223 (owner 2026-12-14; contract.json#cardPayments.zoneSwitch): Dispatch › Rides & stops "Card & Apple Pay":
 * the zone's switch (default OFF) and "Hold extra %" (default 20). Pay in car always stays. Tunisia: cash only, locked.
 */
export function CardPaymentsCard({ zone, onChange, disabled, country }: Props) {
  const locked = isCashOnlyCountry(country);
  const value = cardPaymentsOf(zone.cardPayments, country);
  const session = useLiveSessionMaybe();
  const setting = useQuery({ queryKey: ["live", "two-factor"], enabled: Boolean(session), queryFn: () => loadTwoFactorSetting(session!.client) });
  const twoFactorNote = cardTwoFactorNote(setting.data ?? null);
  return (
    <Card title={tr("Card & Apple Pay")} tone="blue" icon={<CreditCard size={18} />} help={tr("Riders in this zone can pay the ride by card or Apple Pay (Stripe), next to Pay in car. The card is held at booking for the price plus the extra % and only the final price is charged at the end.")}>
      <Row info="dispatch.cardPayments.on" label={tr("Riders can pay by card and Apple Pay")} help={locked ? tr("This country is cash only: card and Apple Pay stay off.") : tr("Off: riders see only Pay in car. Usual value: off until Stripe is connected.")} on={value.on} disabled={disabled || locked} onToggle={(on) => { if (on && !confirmCardOn(tr(CARD_ON_QUESTION))) return; onChange({ ...zone, cardPayments: { ...value, on } }); }} />
      {/* v0.18.226 P1 step 8 (a): card ON is published only while two-step sign-in is required for every admin. */}
      {twoFactorNote && !locked ? <p className="pl-warn" data-testid="card-two-factor-note">{trx(twoFactorNote)} <Link to="/team">{trx(CARD_TWO_FACTOR_LINK)}</Link></p> : null}
      <Row info="dispatch.cardPayments.holdPercent" label={tr("Hold extra %")} help={tr("Held on the card above the price at booking, so a longer ride is covered. 0 to 100, usual value 20.")}>
        <Num whole label={tr("Hold extra %")} value={value.holdPercent} unit="%" min={HOLD_PERCENT_MIN} max={HOLD_PERCENT_MAX} disabled={disabled || locked} onChange={(pct) => onChange({ ...zone, cardPayments: { ...value, holdPercent: clampHoldPercent(pct) } })} />
      </Row>
    </Card>
  );
}
