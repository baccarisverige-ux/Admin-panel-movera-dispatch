import { RotateCcw } from "lucide-react";
import { Link } from "react-router";
import { tr, trn } from "../i18n";
import { Card, Choice, Num, Row } from "./fields";
import { REOFFER_RANGES, REOFFER_WAIT_START, reofferWarnings, type ReofferAs, type ReofferRules, type ReofferWarning } from "./reoffer";
import type { ZoneDispatch } from "./rules";

/** Dispatch › Radar · Exclusive › Exclusive › Coming back to a driver (DispatchDocument.reoffer, contract v0.18.241). */
export function ComebackCard({ zone, onChange, disabled, zoneId }: { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean; zoneId: string }) {
  const rules = zone.reoffer;
  const set = (patch: Partial<ReofferRules>) => onChange({ ...zone, reoffer: { ...rules, ...patch } });
  const yesNo = [{ id: "yes", label: tr("Yes") }, { id: "no", label: tr("No") }] as const;
  const as: { id: ReofferAs; label: string }[] = [{ id: "either", label: tr("As before") }, { id: "exclusive", label: tr("As Exclusive") }, { id: "radar", label: tr("As Radar") }];
  // Two times No: it never comes back, so how and when do not matter.
  const off = disabled || (!rules.afterExclusive && !rules.afterRadar);
  const [minDrivers, maxDrivers] = REOFFER_RANGES.othersFirstDrivers;
  const warning: Record<ReofferWarning, string> = {
    limitOne: tr("“Ask one driver at most” is 1: nothing can ever come back to a driver."),
    exclusiveOff: tr("Exclusive is off in this zone, so a ride never comes back as Exclusive."),
    radarOff: tr("Radar is off in this zone, so a ride never comes back as Radar."),
    waitTooLong: tr("The wait is as long as the whole search ({0} min), so a ride now never comes back.", [zone.searchStopAfterMin]),
  };
  return (
    <Card title={tr("Coming back to a driver")} tone="blue" icon={<RotateCcw size={18} />} help={tr("A driver declined a ride or let its offer run out. May the same ride come to that driver again in this search? Untouched: as before.")}>
      <Row info="dispatch.offer.reofferAfterExclusive" label={tr("After an Exclusive he declined or ignored")} help={tr("Yes: the ride may come back. No: never again in this search.")}>
        <Choice label={tr("After an Exclusive he declined or ignored")} value={rules.afterExclusive ? "yes" : "no"} options={yesNo} disabled={disabled} onChange={(value) => set({ afterExclusive: value === "yes" })} />
      </Row>
      <Row info="dispatch.offer.reofferAfterRadar" label={tr("After a Radar offer he declined or ignored")} help={tr("Yes: the ride may come back. No: never again in this search.")}>
        <Choice label={tr("After a Radar offer he declined or ignored")} value={rules.afterRadar ? "yes" : "no"} options={yesNo} disabled={disabled} onChange={(value) => set({ afterRadar: value === "yes" })} />
      </Row>
      <Row info="dispatch.offer.reofferAs" label={tr("How it comes back")} help={tr("As before: in Radar rounds; as Exclusive only when Radar is off.")}>
        <Choice label={tr("How it comes back")} value={rules.as} options={as} disabled={off} onChange={(value) => set({ as: value })} />
      </Row>
      <Row info="dispatch.offer.reofferOthersFirst" label={tr("Other drivers first")} help={tr("This many other drivers get the ride first. When nobody else can be asked, it may come back sooner.")} on={rules.othersFirst.on} disabled={off} onToggle={(on) => set({ othersFirst: { ...rules.othersFirst, on } })}>
        <Num whole label={tr("Other drivers first, drivers")} value={rules.othersFirst.drivers} unit="drivers" min={minDrivers} max={maxDrivers} disabled={off} onChange={(drivers) => set({ othersFirst: { ...rules.othersFirst, drivers: Math.round(drivers) } })} />
      </Row>
      <Row info="dispatch.offer.reofferWait" label={tr("Wait before it comes back")} help={tr("Seconds, counted from when the driver declined or the offer ran out.")} on={rules.waitSeconds > 0} disabled={off} onToggle={(on) => set({ waitSeconds: on ? REOFFER_WAIT_START : 0 })}>
        <Num whole label={tr("Wait before it comes back, seconds")} value={rules.waitSeconds} unit="s" min={1} max={REOFFER_RANGES.waitSeconds[1]} disabled={off} onChange={(seconds) => set({ waitSeconds: Math.round(seconds) })} />
      </Row>
      {reofferWarnings(zone).map((id) => <p key={id} className="dx-note warn" role="status">{warning[id]}</p>)}
      <p className="dx-note">{tr('How they combine: "Ask one driver at most" is the hard limit and always wins. A "No" above stops it after the first time. "Other drivers first" and the wait must BOTH be met before it comes back.')}</p>
      <p className="dx-note"><span>{trn("Ask one driver at most: {0}. Change it in {1}.", zone.reaskLimit, <Link to={`/dispatch?tab=best&zone=${zoneId}&card=Pickup+limits`}>{tr("Dispatch › Best driver")}</Link>)}</span></p>
    </Card>
  );
}
