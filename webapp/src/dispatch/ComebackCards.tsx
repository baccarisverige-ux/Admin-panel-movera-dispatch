import { Clock, ListChecks, RotateCcw } from "lucide-react";
import { Card, Choice, Num, Row, Switch } from "./fields";
import type { ReofferAs, ReofferRules, ZoneDispatch } from "./rules";
import { clock, overviewOf, whatWillHappen, type Text } from "./whatWillHappen";
import { tr, trx } from "../i18n";

/**
 * v0.18.190 (owner 2026-11-29, 2026-11-30 "Yes, build"; mockup Rules plan/screens-2026-11-29/admin-dispatch-current-plus):
 * three cards added to the current Dispatch › Radar · Exclusive tab. Nothing else on the tab changes.
 */
type Props = { zone: ZoneDispatch; onChange: (next: ZoneDispatch) => void; disabled: boolean };

const say = (text: Text) => trx(text.key, text.args ?? []);

/** Overview: what is on in this zone and its values, in one line of chips. */
export function OverviewCard({ zone }: { zone: ZoneDispatch }) {
  return (
    <Card title={tr("Overview")} tone="green" icon={<ListChecks size={18} />} help={tr("What is on in this zone now, in one line.")}>
      <div className="dx-overview" data-testid="dispatch-overview">
        {overviewOf(zone).map((chip, index) => <span key={index}>{say(chip)}</span>)}
      </div>
    </Card>
  );
}

/** What will happen: the timeline when nobody accepts, computed from the zone's values (changes show at once). */
export function WhatWillHappenCard({ zone }: { zone: ZoneDispatch }) {
  return (
    <Card title={tr("What will happen")} tone="blue" icon={<Clock size={18} />} help={tr("Computed from this zone's values now, if every driver lets the offer pass. Changes here update it at once.")}>
      <ol className="dx-happen" data-testid="dispatch-timeline">
        {whatWillHappen(zone).map((step, index) => (
          <li key={index} className={`dx-tl-${step.kind}`}>
            <time>{step.atSec === null ? tr("end") : clock(step.atSec)}</time>
            <span className="dx-tl-dot" aria-hidden="true" />
            <span><b>{say(step.title)}</b><small>{say(step.detail)}</small></span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Coming back to a driver (DispatchDocument.reoffer + the same reaskLimit as Dispatch › Rules). */
export function ComebackCard({ zone, onChange, disabled }: Props) {
  const r = zone.reoffer;
  const set = (patch: Partial<ReofferRules>) => onChange({ ...zone, reoffer: { ...r, ...patch } });
  const yesNo = [{ id: "yes", label: tr("Yes") }, { id: "no", label: tr("No") }] as const;
  const asOptions: { id: ReofferAs; label: string; hint?: string }[] = [
    { id: "either", label: tr("As before"), hint: tr("Radar rounds show him again; an Exclusive is asked again only with Radar off, after the ask-again wait.") },
    { id: "exclusive", label: tr("As Exclusive") },
    { id: "radar", label: tr("As Radar") },
  ];
  const neverBack = !r.afterExclusive && !r.afterRadar;
  return (
    <Card title={tr("Coming back to a driver")} tone="blue" icon={<RotateCcw size={18} />} help={tr("When a driver said no or let an offer run out, may the same ride come back to him in this search?")}>
      <Row label={tr("Ask one driver at most")} help={tr("A driver who declined or let this many offers of the same ride run out is not asked again for it. Same setting as Dispatch › Rules.")}>
        <Num label={tr("Ask one driver at most, offers")} value={zone.reaskLimit} unit="offers" min={1} max={5} disabled={disabled} onChange={(reaskLimit) => onChange({ ...zone, reaskLimit: Math.round(reaskLimit) })} />
      </Row>
      <Row label={tr("After an Exclusive he declined or ignored")} help={tr("Can the ride come back to him?")}>
        <Choice label={tr("After an Exclusive he declined or ignored")} value={r.afterExclusive ? "yes" : "no"} options={yesNo} disabled={disabled} onChange={(v) => set({ afterExclusive: v === "yes" })} />
      </Row>
      <Row label={tr("After a Radar offer he declined or ignored")} help={tr("Can the ride come back to him?")}>
        <Choice label={tr("After a Radar offer he declined or ignored")} value={r.afterRadar ? "yes" : "no"} options={yesNo} disabled={disabled} onChange={(v) => set({ afterRadar: v === "yes" })} />
      </Row>
      <Row label={tr("How it comes back")} help={tr("The way the ride is shown to him the next time.")}>
        <Choice label={tr("How it comes back")} value={r.as} options={asOptions} disabled={disabled || neverBack} onChange={(as) => set({ as })} />
      </Row>
      <Row label={tr("Other drivers first")} help={tr("It goes to this many other drivers before it can come back to him.")}>
        <Num label={tr("Other drivers first, drivers")} value={r.othersFirst.drivers} unit="drivers" min={1} max={10} disabled={disabled || neverBack || !r.othersFirst.on} onChange={(drivers) => set({ othersFirst: { ...r.othersFirst, drivers: Math.round(drivers) } })} />
        <Switch label={tr("Other drivers first")} on={r.othersFirst.on} disabled={disabled || neverBack} onChange={(on) => set({ othersFirst: { ...r.othersFirst, on } })} />
      </Row>
      <Row label={tr("Wait before it comes back")} help={tr("Seconds since he said no or let it run out. Off = no wait.")}>
        <Num label={tr("Wait before it comes back, seconds")} value={r.waitSeconds} unit="s" min={0} max={600} disabled={disabled || neverBack || r.waitSeconds === 0} onChange={(waitSeconds) => set({ waitSeconds: Math.round(waitSeconds) })} />
        <Switch label={tr("Wait before it comes back")} on={r.waitSeconds > 0} disabled={disabled || neverBack} onChange={(on) => set({ waitSeconds: on ? 30 : 0 })} />
      </Row>
      <p className="dx-note dx-combine">{tr("How they combine: “Ask one driver at most” is the hard limit and always wins. With {0}, a driver sees this ride at most {0} times in one search, whatever the rules above say. A “No” above stops it after the first time. “Other drivers first” and the wait must BOTH be met before it comes back.", [zone.reaskLimit])}</p>
    </Card>
  );
}
