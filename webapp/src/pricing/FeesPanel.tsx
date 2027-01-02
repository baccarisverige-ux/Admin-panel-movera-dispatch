import { Plus, Route, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { countrySettingsOf } from "../config/countrySettings";
import { useCountrySettings } from "../config/useCountrySettings";
import type { MarketId } from "../markets/markets";
import { NumberField } from "./NumberField";
import { MIN_TRIP_METERS, currencySymbol, feeMax, inputStep, money, roundingOptions, routeMax, type CategoryDef, type FixedRoute, type Problem, type ZoneBook, type ZoneFees } from "./zonePricing";
import { tr, trn, trx } from "../i18n";
import { PickupLockCard } from "./PickupLockCard";
import { standardZoneId } from "../markets/markets";
import { FEATURE_INDEX, featureTarget } from "../dispatch/featureIndex";
import { SettingInfo } from "../ui/SettingInfo";
import { isHidden } from "../dispatch/hiddenSettings";
import { market } from "../markets/markets";
import { CLEANING_ASK_HOURS, cleaningMaxMinor, type CleaningClaims } from "./cleaningClaims";

type FeesProps = {
  zoneName: string;
  /** v0.18.222: the zone id of the page (the country standard shows no "Own value" / "Use country standard"). */
  zoneId?: string;
  airport: boolean;
  currency: MarketId;
  book: ZoneBook;
  published: ZoneBook;
  problems: Problem[];
  canEdit: boolean;
  onChange: (patch: Partial<ZoneFees>) => void;
};

const FEE_ROWS: { key: "airportPickup" | "airportDropoff" | "reservationFee" | "cleaningFee"; label: string; hint: string }[] = [
  { key: "airportPickup", get label() { return tr("Airport pickup fee"); }, get hint() { return tr("Added when the ride starts at an airport"); } },
  { key: "airportDropoff", get label() { return tr("Airport drop-off fee"); }, get hint() { return tr("Added when the ride ends at an airport"); } },
  { key: "reservationFee", get label() { return tr("Reservation fee"); }, get hint() { return tr("Added to rides booked ahead"); } },
  { key: "cleaningFee", get label() { return tr("Cleaning or damage fee"); }, get hint() { return tr("Only saved for now: no ride is charged this fee yet"); } },
];

/** Zone fees that apply to every category. */
export function FeesPanel({ zoneName, zoneId = "", airport, currency, book, published, problems, canEdit, onChange }: FeesProps) {
  const symbol = currencySymbol(currency);
  const bad = new Set(problems.map((problem) => problem.path));
  // Job 23: a published cleaning fee above the maximum may stay, so its box has no hard limit; the note says the maximum
  // and validateZoneBook stops any other fee above it.
  const cleaningMax = feeMax("cleaningFee", currency);
  const highFeeLive = published.fees.cleaningFee > cleaningMax;
  // Q5/Q6: tips are one list per country (Pricing › Tips & limits); the zone's old tip presets are no longer used.
  const tips = countrySettingsOf(useCountrySettings().book, currency).tips;
  return (
    <div className="fee-grid">
      {FEE_ROWS.map((row) => (
        <div key={row.key} className="fee-card">
          <div>
            <strong>{trx(row.label)}</strong>
            <small>{trx(row.hint)}</small>
          </div>
          <NumberField info={`pricing.fee.${row.key}`} label={trx(row.label)} was={published.fees[row.key]} value={book.fees[row.key]} unit={symbol} money={currency} step={inputStep(currency)} max={row.key === "cleaningFee" && highFeeLive ? undefined : feeMax(row.key, currency)} disabled={!canEdit} changed={book.fees[row.key] !== published.fees[row.key]} invalid={bad.has(`fees.${row.key}`)} onChange={(value) => onChange({ [row.key]: value })} />
          {row.key === "cleaningFee" && highFeeLive && book.fees.cleaningFee > cleaningMax ? <small className="fee-note" data-testid="cleaning-fee-high" role="status">{tr("Above the maximum of {0}. The saved fee can stay; a new fee can be at most {0}.", [money(cleaningMax, currency)])}</small> : null}
          {row.key.startsWith("airport") && !airport && book.fees[row.key] > 0 ? <small className="fee-note">{trn("{0} is not an airport zone, so this only applies to rides to or from an airport.", zoneName)}</small> : null}
        </div>
      ))}
      {/* Owner 2026-11-20 "Remove if its safe": no Tolls switch; tollsPassThrough stays stored, no tolls are priced (CONTRACT.md:261). */}
      <div className="fee-card" data-testid="fees-tips-moved">
        <div>
          <strong>{tr("Tips")}</strong>
          <small>{tr("One list for all of the country, in Tips & limits")}</small>
        </div>
        <div className="tip-preview">{tips.filter((tip) => tip.enabled).map((tip) => <span key={tip.id}>{money(tip.amount, currency)}</span>)}</div>
        <Link className="link-action" to={`/pricing?tab=extras&section=tips&zone=${encodeURIComponent(book.zoneId)}`}>{tr("Edit in Tips & limits")}</Link>
      </div>
      <div className="fee-card">
        <div>
          <strong>{tr("Rounding")}</strong>
          <small>{tr("Final price is rounded to this step")}</small>
        </div>
        <select aria-label={tr("Rounding")} value={book.fees.rounding} disabled={!canEdit} onChange={(event) => onChange({ rounding: Number(event.target.value) })}>
          {roundingOptions(currency).map((step) => <option key={step} value={step}>{step < 0.05 ? tr("No rounding") : tr("Nearest {0}", [money(step, currency)])}</option>)}
        </select><SettingInfo id="pricing.fee.rounding" label={tr("Rounding")} />
      </div>
      <div className="fee-card" data-testid="fees-min-trip">
        <div>
          <strong>{tr("Shortest trip")}</strong>
          <small>{tr("A drop-off closer than this to the pickup is refused: the rider sees \"Drop-off is too close to pickup\". 0 = off.")}</small>
        </div>
        <NumberField whole info="pricing.fee.minTrip" label={tr("Shortest trip")} was={published.fees.minTripMeters} value={book.fees.minTripMeters} unit="m" step={10} min={MIN_TRIP_METERS.min} max={MIN_TRIP_METERS.max} disabled={!canEdit} changed={book.fees.minTripMeters !== published.fees.minTripMeters} invalid={bad.has("fees.minTripMeters")} onChange={(value) => onChange({ minTripMeters: Math.round(value) })} />
      </div>
      {/* v0.18.259 (contract.json#cleaningClaims.setting; owner decisions 185-188): off by default; a currency without a
          maximum (TND) cannot switch it on. */}
      {book.fees.cleaningClaims ? <CleaningClaimsCard value={book.fees.cleaningClaims} published={published.fees.cleaningClaims} currency={currency} canEdit={canEdit}
        invalid={bad.has("fees.cleaningClaims")} onChange={(cleaningClaims) => onChange({ cleaningClaims })} /> : null}
      <PickupLockCard lock={book.fees.pickupLock} was={published.fees.pickupLock?.meters} isStandard={zoneId === standardZoneId(currency)} canEdit={canEdit}
        changed={JSON.stringify(book.fees.pickupLock ?? null) !== JSON.stringify(published.fees.pickupLock ?? null)} invalid={bad.has("fees.pickupLock")}
        dispatchHref={featureTarget(FEATURE_INDEX.find((entry) => entry.id === "pickup-move")!, zoneId === standardZoneId(currency) ? "" : zoneId)}
        onChange={(pickupLock) => onChange({ pickupLock })} />
    </div>
  );
}

type RoutesProps = {
  currency: MarketId;
  categories: CategoryDef[];
  routes: FixedRoute[];
  /** The routes that are live. */
  published?: FixedRoute[];
  problems: Problem[];
  canEdit: boolean;
  zoneId: string;
  onChange: (routes: FixedRoute[]) => void;
};

/** Flat prices for a known trip, like the airport to the city centre. Not shown on the live page (dispatch/hiddenSettings.ts). */
export function FixedRoutes({ currency, categories, routes, published = [], problems, canEdit, zoneId, onChange }: RoutesProps) {
  const bad = new Set(problems.map((problem) => problem.path));
  const patch = (id: string, change: Partial<FixedRoute>) => onChange(routes.map((route) => (route.id === id ? { ...route, ...change } : route)));
  if (isHidden("fixed-routes")) return null;
  return (
    <section className="dash-card" aria-labelledby="routes-title">
      <div className="card-head">
        <h3 id="routes-title">{trn("{0} Fixed-price routes", <Route size={16} aria-hidden="true" />)}</h3>
        <span className="fine-print">{tr("A flat price instead of km and min")}</span>
      </div>
      <div className="routes">
        {routes.length === 0 ? <p className="state-line">{tr("No fixed-price route in this zone. Riders pay by km and min.")}</p> : (
          <ul className="route-list">
            {routes.map((route) => (
              <li key={route.id} className={bad.has(`routes.${route.id}`) ? "invalid" : undefined}>
                <Route size={16} aria-hidden="true" />
                <input aria-label={tr("Route from")} placeholder={tr("From, e.g. Arlanda")} value={route.from} disabled={!canEdit} onChange={(event) => patch(route.id, { from: event.target.value })} /><SettingInfo id="pricing.route.places" label={tr("Route from")} />
                <span aria-hidden="true">→</span>
                <input aria-label={tr("Route to")} placeholder={tr("To, e.g. City")} value={route.to} disabled={!canEdit} onChange={(event) => patch(route.id, { to: event.target.value })} /><SettingInfo id="pricing.route.places" label={tr("Route to")} />
                <select aria-label={tr("Route category")} value={route.categoryId} disabled={!canEdit} onChange={(event) => patch(route.id, { categoryId: event.target.value })}>
                  {categories.map((category) => <option key={category.id} value={category.id}>{trx(category.label)}</option>)}
                </select><SettingInfo id="pricing.route.category" label={tr("Route category")} />
                <NumberField info="pricing.route.price" label={tr("Route price")} was={published.find((item) => item.id === route.id)?.price} value={route.price} unit={currencySymbol(currency)} money={currency} step={inputStep(currency)} max={routeMax(currency)} disabled={!canEdit} onChange={(value) => patch(route.id, { price: value })} />
                <button data-command="admin.pricing.edit" type="button" className="icon-ghost" aria-label={tr("Remove route {0} to {1}", [route.from, route.to])} disabled={!canEdit} onClick={() => onChange(routes.filter((item) => item.id !== route.id))}><Trash2 size={15} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
        <button data-command="admin.pricing.edit" type="button" className="dash-btn small ghost" disabled={!canEdit} onClick={() => onChange([...routes, { id: `${zoneId}-route-${routes.length + 1}-${Date.now() % 100000}`, from: "", to: "", categoryId: categories[0]?.id ?? "economy", price: 0 }])}>{trn("{0} Add fixed route", <Plus size={14} aria-hidden="true" />)}</button>
      </div>
    </section>
  );
}

/** v0.18.259: drivers may ask for a cleaning fee in this zone; customers may pay an approved claim in the app. */
function CleaningClaimsCard({ value, published, currency, canEdit, invalid, onChange }: { value: CleaningClaims; published?: CleaningClaims; currency: MarketId; canEdit: boolean; invalid: boolean; onChange: (next: CleaningClaims) => void }) {
  const code = market(currency).currency;
  const max = cleaningMaxMinor(code);
  const noMax = max === null;
  const changed = JSON.stringify(value) !== JSON.stringify(published ?? null);
  return (
    <div className={`fee-card${changed ? " changed" : ""}`} data-testid="fees-cleaning-claims">
      <div>
        <strong>{tr("Cleaning fee claims")}</strong>
        <small>{tr("After a ride the driver may ask for a cleaning fee with photos. Support approves an amount or refuses. Nothing is charged by itself. All of it is paid out like the driver's other earnings: to the driver, or to the company for a company member.")}</small>
      </div>
      <label className="switch-row">
        <input type="checkbox" aria-label={tr("Drivers may ask for a cleaning fee")} checked={value.on} disabled={!canEdit || (noMax && !value.on)} onChange={(event) => onChange({ ...value, on: event.target.checked })} />
        <span>{tr("Drivers may ask for a cleaning fee")}</span>
      </label><SettingInfo id="pricing.cleaningClaims.on" label={tr("Drivers may ask for a cleaning fee")} />
      <label className="switch-row">
        {/* L's critical note: locked and off until the server's card payout for a cleaning fee is OK. */}
        <input type="checkbox" aria-label={tr("Customers may pay an approved claim in the app")} checked={false} disabled readOnly />
        <span>{tr("Customers may pay an approved claim in the app")}</span>
      </label><SettingInfo id="pricing.cleaningClaims.chargeOn" label={tr("Customers may pay an approved claim in the app")} />
      <small className="fee-note" data-testid="cleaning-charge-locked">{tr("Locked off: paying in the app comes when the server's payout for it is ready.")}</small>
      <small>{tr("Driver asks within")}</small>
      <NumberField whole info="pricing.cleaningClaims.askWithinHours" label={tr("Driver asks within")} was={published?.askWithinHours} value={value.askWithinHours} unit={tr("hours")} step={1} min={CLEANING_ASK_HOURS.min} max={CLEANING_ASK_HOURS.max} disabled={!canEdit}
        onChange={(askWithinHours) => onChange({ ...value, askWithinHours })} />
      {noMax ? <small className="fee-note" data-testid="cleaning-claims-no-max" role="status">{tr("This currency has no maximum for a cleaning fee, so claims cannot be switched on.")}</small>
        : <small className="fee-note">{tr("At most {0} per claim.", [money(max / 100, currency)])}</small>}
      {invalid && !noMax ? <small className="fee-note" role="alert">{tr("Check this setting.")}</small> : null}
    </div>
  );
}
