import { Link } from "react-router";
import { Car, Layers, ListOrdered, Plus, Power, Radar, Route, Smartphone, Target, Trash2 } from "lucide-react";
import { ComebackCard } from "./ComebackCard";
import { Card, Choice, Num, Row, Switch } from "./fields";
import { autoOfflineText } from "./offerRules";
import { OverviewCard, WhatWillHappenCard } from "./OverviewCards";
import { RADAR_LIST_MAX, radarListShown, type OfferMode, type StartMode, type ZoneDispatch } from "./rules";
import { tr, trn } from "../i18n";
import { CONFIG_DEFAULTS } from "../config/zoneDefaults";
import { OLD_POSITION_SECONDS_RANGE, oldPositionSecondsOf } from "./oldPosition";
import { SILENT_RANGES, SILENT_RIDE_MINUTES, silentValue } from "./silent";

type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean; zoneId: string };

/**
 * v0.18.9 (owner 2026-11-01, rule 16): what goes out first in this zone (DispatchDocument.start). A time rule and a
 * forced mode (Live) still win. Shown at the top of the Radar and the Exclusive tab.
 */
export function StartOrderCard({ zone, onChange, disabled, zoneId }: Props) {
  const start = zone.start;
  const setStart = (patch: Partial<ZoneDispatch["start"]>) => onChange({ ...zone, start: { ...start, ...patch } });
  const options: { id: StartMode; label: string; hint?: string }[] = [
    { id: "auto", label: tr("As Which mode runs"), hint: tr("By how busy the zone is, or the main mode you chose (as before).") },
    { id: "exclusive", label: tr("Exclusive first") },
    { id: "radar", label: tr("Radar first") },
    { id: "byDistance", label: tr("By distance"), hint: tr("Exclusive first when the nearest driver is close, else Radar first.") },
    { id: "both", label: tr("Both at the same time"), hint: tr("Exclusive to the best driver and Radar to the next drivers at once. The first to accept gets it; the other offers are withdrawn. A Radar driver of that first round can still get an Exclusive later.") },
  ];
  return (
    <Card title={tr("Start & order")} tone="green" icon={<ListOrdered size={18} />} help={tr("Which offer goes out first when a ride is booked in this zone. A time rule and a mode forced in Live still win.")}>
      <Row info="dispatch.offer.whatStartsFirst" label={tr("What starts first")}>
        <Choice label={tr("What starts first")} value={start.mode} disabled={disabled} onChange={(mode) => setStart({ mode })} options={options} />
      </Row>
      {start.mode === "byDistance" ? (
        <Row info="dispatch.offer.exclusiveFirstWhenTheNearestDriver" label={tr("Exclusive first when the nearest driver is within")} help={tr("Farther away: Radar first.")}>
          <Num label={tr("Exclusive first within")} value={start.nearKm} unit="km" step={0.5} min={0.5} max={50} disabled={disabled} onChange={(nearKm) => setStart({ nearKm })} />
        </Row>
      ) : null}
      <p className="dx-note">{trn("{0} After the first offer each mode follows its own If nobody accepts. Busy level and time rules are in {1}.", <ListOrdered size={13} aria-hidden="true" />, <Link to={`/dispatch?zone=${zoneId}&card=Which+mode+runs`}>{tr("Dispatch › Modes")}</Link>)}</p>
    </Card>
  );
}

/** v0.18.9: a mode's own distance steps, or the shared search distance (Best driver) when "Same as search distance" is on. */
function ModeSteps({ zone, onChange, disabled, mode }: Props & { mode: OfferMode }) {
  const own = zone[mode].steps;
  const shared = zone.radius.steps;
  const same = !own;
  const setSteps = (steps: number[] | undefined) => {
    const next = { ...zone[mode] };
    if (steps) next.steps = steps;
    else delete next.steps;
    onChange({ ...zone, [mode]: next });
  };
  const steps = own ?? shared;
  return (
    <Row info="dispatch.offer.distanceSteps" label={tr("Distance steps")} help={same ? tr("Same as the search distance in Best driver: {0} km.", [shared.join(" → ")]) : tr("Own steps for this mode. The search grows one step at a time. Radar and Exclusive may have a different number of steps: the shorter list stays at its widest step.")}>
      <Switch label={tr("Same as search distance")} on={same} disabled={disabled} onChange={(on) => setSteps(on ? undefined : [...shared])} />
      {same ? null : (
        <div className="dx-steps" role="group" aria-label={tr("{0} distance steps", [tr(mode === "radar" ? "Radar" : "Exclusive")])}>
          {steps.map((km, index) => (
            <span key={index} className="dx-step">
              <Num label={tr("{0} step {1}", [tr(mode === "radar" ? "Radar" : "Exclusive"), index + 1])} value={km} unit="km" step={0.5} min={0.5} max={50} disabled={disabled} onChange={(next) => setSteps(steps.map((item, at) => (at === index ? next : item)))} />
              {steps.length > 1 ? <button data-command="admin.dispatch.edit" type="button" className="icon-ghost" aria-label={tr("Remove step {0}", [index + 1])} disabled={disabled} onClick={() => setSteps(steps.filter((_, at) => at !== index))}><Trash2 size={13} aria-hidden="true" /></button> : null}
            </span>
          ))}
          {steps.length < 5 ? <button data-command="admin.dispatch.edit" type="button" className="dash-btn small ghost" disabled={disabled} onClick={() => setSteps([...steps, Math.min(50, (steps[steps.length - 1] ?? 1) + 2)])}>{trn("{0} Add a step", <Plus size={13} aria-hidden="true" />)}</button> : null}
        </div>
      )}
    </Row>
  );
}

/** Radar · Exclusive · Reservations › Radar: the zone's Radar rules and what the driver app shows. */
export function RadarRules({ zone, onChange, disabled, zoneId }: Props) {
  const set = (patch: Partial<ZoneDispatch>) => onChange({ ...zone, ...patch });
  const app = zone.radarApp;
  const setApp = (patch: Partial<ZoneDispatch["radarApp"]>) => set({ radarApp: { ...app, ...patch } });
  const off = disabled || !zone.radar.on;
  return (
    <>
      <OverviewCard zone={zone} />
      <WhatWillHappenCard zone={zone} />
      <StartOrderCard zone={zone} onChange={onChange} disabled={disabled} zoneId={zoneId} />
      <Card title={tr("Radar")} info="dispatch.offer.radar" tone="purple" icon={<Radar size={18} />} help={tr("One request is shown to several nearby drivers at once. The first to accept gets it.")} off={!zone.radar.on} aside={<Switch label={tr("Radar")} on={zone.radar.on} disabled={disabled} onChange={(on) => set({ radar: { ...zone.radar, on } })} />}>
        <Row info="dispatch.offer.driversWhoSeeIt" label={tr("Drivers who see it")} help={tr("The nearest suitable drivers, all at the same time.")}>
          <Num label={tr("Radar drivers")} value={zone.radar.drivers} unit="drivers" min={1} max={30} disabled={off} onChange={(drivers) => set({ radar: { ...zone.radar, drivers } })} />
        </Row>
        <Row info="dispatch.offer.timeOnTheRadar" label={tr("Time on the radar")} help={tr("How long the request stays before the next step. A radar group sent from Live or the Dashboard counts down this time too.")}>
          <Num label={tr("Radar time")} value={zone.radar.seconds} unit="s" min={5} max={120} disabled={off} onChange={(seconds) => set({ radar: { ...zone.radar, seconds } })} />
          {zone.secondsDefaulted?.includes("radar") ? <small className="as-help" data-testid="radar-seconds-defaulted">{tr("Set to the default because it was 0")}</small> : null}
        </Row>
        <Row info="dispatch.offer.ifNobodyAccepts" label={tr("If nobody accepts")}>
          <Choice label={tr("After Radar")} value={zone.radar.then} disabled={off} onChange={(then) => set({ radar: { ...zone.radar, then } })} options={[{ id: "widen", label: tr("Wider area") }, { id: "exclusive", label: tr("Exclusive") }, { id: "widen_then_exclusive", label: tr("Wider area, then Exclusive") }]} />
        </Row>
        <ModeSteps zone={zone} onChange={onChange} disabled={off} zoneId={zoneId} mode="radar" />
        <p className="dx-note">{trn("{0} Wider area: the search distance steps in {1}. Which mode runs, by time or how busy, is in {2}.", <Layers size={13} aria-hidden="true" />, <Link to={`/dispatch?tab=best&zone=${zoneId}&card=Search+distance`}>{tr("Dispatch › Best driver")}</Link>, <Link to={`/dispatch?zone=${zoneId}&card=Which+mode+runs`}>{tr("Dispatch › Modes")}</Link>)}</p>
      </Card>

      <Card title={tr("Radar in the driver app")} tone="purple" icon={<Smartphone size={18} />} help={tr("Two radar screens, each with its own limit: the full-screen list and the offer cards over the map. The driver app detects whether the car is moving.")} off={!zone.radar.on}>
        <div className="dx-sub">
          <b>{trn("{0} Full-screen radar list", <Smartphone size={13} aria-hidden="true" />)}</b>
          <small>{tr("When the driver opens the radar screen: a list of the rides on the radar.")}</small>
          <Row info="dispatch.offer.fullScreenRadar" label={tr("Full-screen radar")} help={tr("Most rides shown in the list at once.")} on={app.fullOn} disabled={off} onToggle={(fullOn) => setApp({ fullOn })}>
            <Num label={tr("Offers on full-screen radar")} before="up to" value={radarListShown(app.full)} unit="offers" min={1} max={RADAR_LIST_MAX} disabled={off || !app.fullOn} onChange={(full) => setApp({ full })} />
          </Row>
          <Row info="dispatch.offer.lockTheFullScreenListWhile" label={tr("Lock the full-screen list while driving")} help={tr("While the car is moving the driver cannot open the list. It opens again as soon as the car stops.")} on={app.fullLockWhileDriving} disabled={off || !app.fullOn} onToggle={(fullLockWhileDriving) => setApp({ fullLockWhileDriving })} />
        </div>
        <div className="dx-sub">
          <b>{trn("{0} Offer cards on the map", <Car size={13} aria-hidden="true" />)}</b>
          <small>{tr("Small offer cards while the driver is on the map screen. Independent of the full-screen list.")}</small>
          <Row info="dispatch.offer.popupOverTheMap" label={tr("Popup over the map")} help={app.popupSplitByDriving ? tr("Most cards at the same time while the car is stopped.") : tr("Most cards at the same time, all the time.")} on={app.popupOn} disabled={off} onToggle={(popupOn) => setApp({ popupOn })}>
            <Num label={tr("Offers in the popup")} before="up to" value={app.popup} unit="cards" min={1} max={5} disabled={off || !app.popupOn} onChange={(popup) => setApp({ popup })} />
          </Row>
          <Row info="dispatch.offer.differentLimitWhileDriving" label={tr("Different limit while driving")} help={tr("On: the cards have their own limit while the car is moving with no rider. Off: one number all the time.")} on={app.popupSplitByDriving} disabled={off || !app.popupOn} onToggle={(popupSplitByDriving) => setApp({ popupSplitByDriving })}>
            {app.popupSplitByDriving ? <Num label={tr("Offer cards while driving")} before="while driving up to" value={app.popupWhileDriving} unit="cards" min={1} max={5} disabled={off || !app.popupOn} onChange={(popupWhileDriving) => setApp({ popupWhileDriving: Math.round(popupWhileDriving) })} /> : null}
          </Row>
          <p className="dx-note">{trn("{0} The app waits about 10 seconds before switching between stopped and driving, so a traffic light does not flip the cards. Cards never pop over the navigation while driving.", <Car size={13} aria-hidden="true" />)}</p>
        </div>
        <Row info="dispatch.offer.hiddenWithComesBackAfter" label={tr("Hidden with ×: comes back after")} help={tr("A trip the driver hid in the Live list can come back if nobody took it and it is still in Radar. It never counts against the driver.")}>
          <Num label={tr("Hidden Radar trip comes back after")} value={zone.hiddenComesBackMin} unit="min" min={1} max={60} disabled={off} onChange={(hiddenComesBackMin) => set({ hiddenComesBackMin })} />
        </Row>
        <p className="dx-note">{trn("{0} No Radar offers while driving a rider. Only Exclusive offers come during a trip.", <Route size={13} aria-hidden="true" />)}</p>
      </Card>

      <Card title={tr("Go offline automatically")} info="dispatch.offer.goOfflineAutomatically" tone="red" icon={<Power size={18} />} help={tr("A driver who lets Exclusive offers run out is set offline, so riders are not kept waiting. Declining an offer never counts.")} off={!zone.autoOffline.on} aside={<Switch label={tr("Go offline automatically")} on={zone.autoOffline.on} disabled={disabled} onChange={(on) => set({ autoOffline: { ...zone.autoOffline, on } })} />}>
        <Row info="dispatch.offer.afterOffersNotAcceptedInA" label={tr("After Exclusive offers ignored in a row")} help={`${autoOfflineText(zone.autoOffline.after)} ${tr("Offers sent during a trip do not count. The driver can go online again at once.")} ${tr("Offers that ran out while the server's live link was down do not count either.")}`}>
          <Num label={tr("Offline after offers not accepted")} value={zone.autoOffline.after} unit="offers" min={1} max={99} disabled={disabled || !zone.autoOffline.on} onChange={(after) => set({ autoOffline: { ...zone.autoOffline, after: Math.round(after) } })} />
        </Row>
      </Card>

      <Card title={tr("Set offline without position")} tone="red" icon={<Power size={18} />} help={tr("A driver online whose phone sends no position for this long (not during a trip) is set offline by the server and told so. 0 = never.")}>
        <Row info="dispatch.offer.setOfflineAfterMinutesWithoutPosition" label={tr("Set offline after minutes without position")} help={tr("Default 5 minutes. The driver can go online again at once. Each automatic set offline is in the audit log.")}>
          <Num label={tr("Set offline after minutes without position")} value={zone.autoOffline.noFixMinutes} unit="min" min={0} max={120} disabled={disabled} onChange={(noFixMinutes) => set({ autoOffline: { ...zone.autoOffline, noFixMinutes: Math.round(noFixMinutes) } })} />
        </Row>
        {/* v0.18.220 (contract.json#silentWhileOnline): before he is set offline, a silent driver is left out of offers, then reminded once. */}
        <Row info="dispatch.offer.silentExcludeSeconds" label={tr("Leave out of offers after seconds without position")} help={tr("Default 35 seconds. A driver whose phone sends no position for this long gets no offers and is not shown to riders. He stays online and is back the moment a position arrives.")}>
          <Num label={tr("Leave out of offers after seconds without position")} value={silentValue(zone.autoOffline, "silentExcludeSeconds")} unit="s" min={SILENT_RANGES.silentExcludeSeconds.min} max={SILENT_RANGES.silentExcludeSeconds.max} disabled={disabled} onChange={(silentExcludeSeconds) => set({ autoOffline: { ...zone.autoOffline, silentExcludeSeconds: Math.round(silentExcludeSeconds) } })} />
        </Row>
        <Row info="dispatch.offer.silentPushSeconds" label={tr("Remind by push after seconds without position")} help={tr("Default 75 seconds. The driver gets one push, “You're still online — open Movera to keep getting rides”. Only once until his phone sends a position again. Must be later than leaving him out of offers.")}>
          <Num label={tr("Remind by push after seconds without position")} value={silentValue(zone.autoOffline, "silentPushSeconds")} unit="s" min={SILENT_RANGES.silentPushSeconds.min} max={SILENT_RANGES.silentPushSeconds.max} disabled={disabled} onChange={(silentPushSeconds) => set({ autoOffline: { ...zone.autoOffline, silentPushSeconds: Math.round(silentPushSeconds) } })} />
        </Row>
        {/* v0.18.303 (contract.json#silentOnRide): off by default. */}
        <Row info="dispatch.offer.silentRide" label={tr("Tell staff and the rider when the phone is silent before pickup")} help={tr("Default off. On a ride before pickup: after these minutes without position the ride is marked “Car lost” for staff and the rider gets one push, and one more when the contact is back. Nothing is cancelled and no other driver is sent.")} on={zone.autoOffline.silentRideOn ?? false} disabled={disabled} onToggle={(silentRideOn) => set({ autoOffline: { ...zone.autoOffline, silentRideOn } })}>
          <Num label={tr("Minutes without position before pickup")} value={zone.autoOffline.silentRideMinutes ?? SILENT_RIDE_MINUTES.default} unit="min" min={SILENT_RIDE_MINUTES.min} max={SILENT_RIDE_MINUTES.max} disabled={disabled} onChange={(silentRideMinutes) => set({ autoOffline: { ...zone.autoOffline, silentRideMinutes: Math.round(silentRideMinutes) } })} />
        </Row>
        <Row info="dispatch.offer.stayOnlineAfterAppRestart" label={tr("Stay online after an app restart (seconds)")} help={tr("Default 120 seconds. A driver who closes the app and opens it again within this time stays online; later he is set offline and told so. 0 = always offline after a restart. The server's clock decides.")}>
          <Num label={tr("Stay online after an app restart (seconds)")} value={zone.autoOffline.reopenGraceSeconds ?? CONFIG_DEFAULTS.reopenGraceSeconds} unit="s" min={0} max={600} disabled={disabled} onChange={(reopenGraceSeconds) => set({ autoOffline: { ...zone.autoOffline, reopenGraceSeconds: Math.round(reopenGraceSeconds) } })} />
        </Row>
      </Card>
    </>
  );
}

/** Radar · Exclusive · Reservations › Exclusive: the zone's Exclusive rules (v0.18.6 G4-E7: no reason texts). */
export function ExclusiveRules({ zone, onChange, disabled, zoneId }: Props) {
  const set = (patch: Partial<ZoneDispatch>) => onChange({ ...zone, ...patch });
  const off = disabled || !zone.exclusive.on;
  return (
    <>
      <OverviewCard zone={zone} />
      <WhatWillHappenCard zone={zone} />
      <StartOrderCard zone={zone} onChange={onChange} disabled={disabled} zoneId={zoneId} />
      <Card title={tr("Exclusive")} info="dispatch.offer.exclusive" tone="blue" icon={<Target size={18} />} help={tr("One request goes to one driver at a time, the best first.")} off={!zone.exclusive.on} aside={<Switch label={tr("Exclusive")} on={zone.exclusive.on} disabled={disabled} onChange={(on) => set({ exclusive: { ...zone.exclusive, on } })} />}>
        <Row info="dispatch.offer.timeToAccept" label={tr("Time to accept")} help={tr("Each driver has this long to say yes.")}>
          <Num label={tr("Exclusive time")} value={zone.exclusive.seconds} unit="s" min={5} max={60} disabled={off} onChange={(seconds) => set({ exclusive: { ...zone.exclusive, seconds } })} />
          {zone.secondsDefaulted?.includes("exclusive") ? <small className="as-help" data-testid="exclusive-seconds-defaulted">{tr("Set to the default because it was 0")}</small> : null}
        </Row>
        {/* v0.18.219 (contract.json#oldPositionOffers): a parked car whose phone only re-sends its last position gets a shorter Exclusive offer. */}
        <Row info="dispatch.offer.oldPositionSeconds" label={tr("Time to accept with an old position")} help={tr("A parked driver whose phone only re-sends its last position may be asleep: the offer runs out sooner and goes to the next driver. Never longer than the time to accept.")}>
          <Num label={tr("Old-position answer time")} value={oldPositionSecondsOf(zone.exclusive.oldPositionSeconds)} unit="s" min={OLD_POSITION_SECONDS_RANGE.min} max={OLD_POSITION_SECONDS_RANGE.max} disabled={off} onChange={(oldPositionSeconds) => set({ exclusive: { ...zone.exclusive, oldPositionSeconds: Math.round(oldPositionSeconds) } })} />
        </Row>
        <Row info="dispatch.offer.driversToTry" label={tr("Drivers to try")} help={tr("One after the other, before the next step.")}>
          <Num label={tr("Exclusive drivers")} value={zone.exclusive.drivers} unit="drivers" min={1} max={10} disabled={off} onChange={(drivers) => set({ exclusive: { ...zone.exclusive, drivers } })} />
        </Row>
        <Row info="dispatch.offer.ifAllSayNo" label={tr("If all say no")}>
          <Choice label={tr("After Exclusive")} value={zone.exclusive.then} disabled={off} onChange={(then) => set({ exclusive: { ...zone.exclusive, then } })} options={[{ id: "radar", label: tr("Radar") }, { id: "widen", label: tr("Wider area") }, { id: "widen_then_radar", label: tr("Wider area, then Radar") }]} />
        </Row>
        <ModeSteps zone={zone} onChange={onChange} disabled={off} zoneId={zoneId} mode="exclusive" />
        <Row info="dispatch.offer.exclusiveWhileDriving" label={tr("Exclusive while driving")} help={tr("Offers for the next ride during a trip. Only Exclusive, never Radar. Off: no more finishing-nearby Exclusives; a driver who has done the country's share of their route (Settings › Offers on a trip) still gets Exclusive rides and booked rides (owner, no switch).")} on={zone.exclusiveWhileDriving.on} disabled={off} onToggle={(on) => set({ exclusiveWhileDriving: { ...zone.exclusiveWhileDriving, on } })}>
          <Num label={tr("Exclusive offers while driving")} before="up to" value={zone.exclusiveWhileDriving.count} unit="at a time" min={1} max={5} disabled={off} onChange={(count) => set({ exclusiveWhileDriving: { ...zone.exclusiveWhileDriving, count } })} />
        </Row>
        <Row info="dispatch.offer.bookedRideForADriverOn" label={tr("Booked ride for a driver on a trip")} help={tr("A driver on a trip gets only Exclusive offers. A booked ride can come to them as Exclusive when they can finish their trip and reach the pickup in time.")} on={zone.bookedNext.on} disabled={off} onToggle={(on) => set({ bookedNext: { ...zone.bookedNext, on } })}>
          <Num label={tr("Driver on a trip can get a booked ride starting within (min)")} value={zone.bookedNext.withinMin} unit="min" min={0} max={240} disabled={off || !zone.bookedNext.on} onChange={(withinMin) => set({ bookedNext: { ...zone.bookedNext, withinMin } })} />
        </Row>
        <p className="dx-note">{trn("{0} The best driver, drivers finishing a ride nearby and favourite drivers are in {1}. What the offer card shows is in {2}.", <Target size={13} aria-hidden="true" />, <Link to={`/dispatch?tab=best&zone=${zoneId}`}>{tr("Dispatch › Best driver")}</Link>, <Link to={`/dispatch?zone=${zoneId}&card=Offer+card`}>{tr("Dispatch › Modes")}</Link>)}</p>
      </Card>
      <ComebackCard zone={zone} onChange={onChange} disabled={disabled} zoneId={zoneId} />
    </>
  );
}
