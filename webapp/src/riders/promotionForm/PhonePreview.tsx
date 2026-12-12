import { tr } from "../../i18n";
import { formatMoney, type MarketId } from "../../markets/markets.ts";
import { textColourOn } from "./contrast.ts";
import { sampleDiscountMinor } from "./WorstCaseCost.ts";
import type { PromotionDraft } from "./model.ts";

/** A real phone frame: Choose a ride tile with the promotion band, the price tag, the new price and the crossed price. */
export function PhonePreview({ draft, country, sampleFareMinor }: { draft: PromotionDraft; country: MarketId; sampleFareMinor: number }) {
  const { percent } = draft.discount;
  // Never above the max discount per ride; nothing off until that required amount is typed.
  const off = sampleDiscountMinor(draft.discount, sampleFareMinor);
  const applies = off > 0;
  const lang = { SE: "sv", FR: "fr", TN: "fr" }[country] as "sv" | "fr";
  const text = draft.riderText[lang] || draft.riderText.en;
  return (
    <figure className="pf-phone" aria-label={tr("Phone preview")}>
      <div className="pf-phone-screen">
        <p className="pf-phone-title">{tr("Choose a ride")}</p>
        <div className="pf-band" style={{ background: draft.look.band, color: textColourOn(draft.look.band) }}>✓ {tr("{0}% promo applied", [percent || 0])}</div>
        <div className="pf-tile">
          <span>Movera</span>
          <span className="pf-prices">
            {applies ? <s>{formatMoney(sampleFareMinor, country)}</s> : null}
            <b className="pf-tag" style={{ background: draft.look.priceTag, color: textColourOn(draft.look.priceTag) }}>{formatMoney(sampleFareMinor - off, country)}</b>
          </span>
        </div>
        {text ? <p className="pf-phone-text">{text}</p> : null}
      </div>
      <figcaption className="pf-hint">{tr("Example fare {0}", [formatMoney(sampleFareMinor, country)])}</figcaption>
    </figure>
  );
}
