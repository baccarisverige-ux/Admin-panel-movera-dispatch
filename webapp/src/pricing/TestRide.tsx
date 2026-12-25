import { useState } from "react";
import { Calculator, X } from "lucide-react";
import type { MarketId } from "../markets/markets";
import { NumberField } from "./NumberField";
import { SurgeSlider } from "./SurgeSlider";
import { useEscape } from "../ui/useEscape";
import { money, quoteRide, type CategoryDef, type QuoteInput, type ZoneBook } from "./zonePricing";
import { riderPerMin } from "./waitingShown";
import { stepLabel } from "./CommissionSteps";
import { tr, trn, trx, trSentences } from "../i18n";
import { isHidden } from "../dispatch/hiddenSettings";

type Props = {
  zoneName: string;
  currency: MarketId;
  categories: CategoryDef[];
  book: ZoneBook;
  liveSurge: number;
  draft: boolean;
  onClose: () => void;
  /** v0.18.7 (G5): the zone's Dispatch switches the apps get with the quote (terms the ride is charged by). */
  terms?: { cancelAfterArrivedIsNoShow: boolean; maxPickupMoveMeters: number; noShowDriverSharePct: number };
};

/** Price preview with the current draft, so changes can be checked before they go live. */
export function TestRide({ zoneName, currency, categories, book, liveSurge, draft, onClose, terms }: Props) {
  const enabled = categories.filter((category) => book.prices[category.id]?.enabled);
  const [input, setInput] = useState<QuoteInput>({
    categoryId: enabled[0]?.id ?? "economy", km: 8, minutes: 18, waitMin: 0, stops: 0, stopWaitMin: 0,
    airportPickup: false, airportDropoff: false, reservation: false, surge: liveSurge, fixedRouteId: null,
  });
  useEscape(onClose);
  const set = (patch: Partial<QuoteInput>) => setInput((current) => ({ ...current, ...patch }));
  const quote = quoteRide(book, input);
  const routes = isHidden("fixed-routes") ? [] : book.routes.filter((route) => route.categoryId === input.categoryId);
  const price = book.prices[input.categoryId];
  return (
    <aside className="test-ride" role="dialog" aria-label={tr("Test a ride")} data-testid="quote-preview">
      <div className="test-ride-head">
        <span className="test-ride-icon"><Calculator size={18} aria-hidden="true" /></span>
        <div>
          <strong>{tr("Test a ride")}</strong>
          <small>{zoneName} · {draft ? tr("with your unpublished changes") : tr("published prices")}</small>
        </div>
        <button data-command="admin.pricing.testRide" type="button" className="icon-ghost" aria-label={tr("Close test a ride")} onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="test-ride-body">
        {/* info-skip: test-ride input, not a setting */}
        <label className="field">{trn("Category{0}", <select aria-label={tr("Quote category")} value={input.categoryId} onChange={(event) => set({ categoryId: event.target.value, fixedRouteId: null })}>
            {categories.map((category) => <option key={category.id} value={category.id} disabled={!book.prices[category.id]?.enabled}>{trx(category.label)}{book.prices[category.id]?.enabled ? "" : tr(" (off)")}</option>)}
          </select>)}</label>
        {routes.length ? (
          /* info-skip: test-ride input, not a setting */
          <label className="field">{trn("Fixed route{0}", <select aria-label={tr("Quote fixed route")} value={input.fixedRouteId ?? ""} onChange={(event) => set({ fixedRouteId: event.target.value || null })}>
              <option value="">{tr("By km and min")}</option>
              {routes.map((route) => <option key={route.id} value={route.id}>{route.from} → {route.to}</option>)}
            </select>)}</label>
        ) : null}
        <div className="test-ride-grid">
          {/* info-skip: test-ride input, not a setting */}
          <label className="field">{trn("Distance{0}", <NumberField label={tr("Quote km")} value={input.km} unit="km" onChange={(km) => set({ km })} />)}</label>
          {/* info-skip: test-ride input, not a setting */}
          <label className="field">{trn("Time{0}", <NumberField label={tr("Quote minutes")} value={input.minutes} unit="min" onChange={(minutes) => set({ minutes })} />)}</label>
          {/* info-skip: test-ride input, not a setting */}
          <label className="field">{trn("Waiting at pickup{0}", <NumberField label={tr("Quote waiting minutes")} value={input.waitMin} unit="min" onChange={(waitMin) => set({ waitMin })} />)}</label>
          {/* info-skip: test-ride input, not a setting */}
          <label className="field">{trn("Extra stops{0}", <NumberField label={tr("Quote stops")} value={input.stops} max={5} onChange={(stops) => set({ stops: Math.round(stops) })} />)}</label>
          {/* info-skip: test-ride input, not a setting */}
          <label className="field">{trn("Waiting at stops{0}", <NumberField label={tr("Quote stop waiting")} value={input.stopWaitMin} unit="min" onChange={(stopWaitMin) => set({ stopWaitMin })} />)}</label>
        </div>
        <div className="check-chips">
          {([["airportPickup", "Airport pickup"], ["airportDropoff", "Airport drop-off"], ["reservation", "Reservation"]] as const).map(([key, label]) => (
            <label key={key} className={input[key] ? "check-chip on" : "check-chip"}>
              {/* info-skip: test-ride input, not a setting */}
              <input type="checkbox" aria-label={tr("Quote {0}", [label])} checked={input[key]} onChange={(event) => set({ [key]: event.target.checked })} />
              {trx(label)}
            </label>
          ))}
        </div>
        {/* info-skip: test-ride input, not a setting */}
        <SurgeSlider compact label={tr("Quote surge")} value={input.surge} onChange={(surge) => set({ surge })} />
      </div>
      {quote.error ? <p className="state-line">{trSentences(quote.error)}</p> : (
        <div className="receipt">
          <ul data-testid="quote-lines">
            {quote.lines.map((line, index) => (
              <li key={`${line.label}-${index}`} className={`r-${line.kind}`}>
                <span>{trx(line.label)}</span>
                <b>{money(line.amount, currency)}</b>
              </li>
            ))}
          </ul>
          <div className="receipt-total">
            <span>{tr("Rider pays")}</span>
            <strong data-testid="quote-total">{money(quote.total, currency)}</strong>
          </div>
          <div className="receipt-split">
            <span>{trn("{0}Driver {1}", <i className="driver" />, money(quote.driverGets, currency))}</span>
            <span>{trn("{0}Movera {1}", <i className="movera" />, money(quote.moveraGets, currency))}</span>
          </div>
          {/* J5b (contract.json#commissionSteps.apps.admin): Test a ride shows the step used (the shared function). */}
          {book.commissionSteps?.[input.categoryId]?.length ? <small data-testid="quote-step">{tr("Step used: {step}", { step: stepLabel(book.commissionSteps[input.categoryId], quote.commissionStep ?? null, book.commission[input.categoryId] ?? 0, currency) })}</small> : null}
          <small>{tr("VAT included. Tips are not part of the price.")}</small>
          {/* v0.18.7 (G5): what the driver and rider apps get as the terms of this ride, from this Pricing (servedConfig) and Dispatch. */}
          {price ? (
            <dl className="test-ride-terms" data-testid="quote-terms" aria-label={tr("Terms the apps get")}>
              {/* A1 (v0.18.85 waitingPriceShown): the rider pays the waiting with the app fee; the driver gets the price typed here. */}
              <div><dt>{tr("Free wait, then per minute")}</dt><dd data-testid="quote-terms-wait">{trn("{0} min · {1}/min incl. app fee · driver gets {2}/min", price.freeWaitMin, money(riderPerMin(price.waitPerMin, price.appFeePct, currency), currency), money(price.waitPerMin, currency))}</dd></div>
              <div><dt>{tr("No-show")}</dt><dd>{terms ? trn("after {0} min · {1} (driver gets {2}%)", price.freeWaitMin, money(price.noShowFee, currency), terms.noShowDriverSharePct) : trn("after {0} min · {1}", price.freeWaitMin, money(price.noShowFee, currency))}</dd></div>
              {terms ? <div><dt>{tr("Cancel after the driver arrived")}</dt><dd>{terms.cancelAfterArrivedIsNoShow ? tr("counts as a no-show") : tr("normal cancel fee")}</dd></div> : null}
              {terms ? <div><dt>{tr("Pickup move")}</dt><dd>{trn("up to {0} m", terms.maxPickupMoveMeters)}</dd></div> : null}
            </dl>
          ) : null}
        </div>
      )}
    </aside>
  );
}
