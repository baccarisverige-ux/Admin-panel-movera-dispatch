import { Clock, ListChecks } from "lucide-react";
import { useSlice } from "../api/hooks";
import { useLiveDispatchControls } from "../live/useLiveDispatchControl";
import { Card } from "./fields";
import { DISPATCH_KEY, emptyDispatchBook, normalizeDispatchBook, type DispatchBook, type ZoneDispatch } from "./rules";
import { clock, overrideLine, overviewOf, whatWillHappen, type Text } from "./whatWillHappen";
import { tr, trx } from "../i18n";

/**
 * Job dispatch-comeback (contract v0.18.190; owner 2026-11-29 "Add only to current admin screen what would happen ...
 * Also add overview", 2026-11-30 "Yes, build"; mockup Rules plan/screens-2026-11-29/admin-dispatch-current-plus):
 * two read-only cards on Dispatch › Radar · Exclusive. They send nothing; Coming back to a driver is ComebackCard (job 34).
 */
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

/** The zone's pause / forced mode: the server's on live (as Dispatch › Live), the demo book otherwise. Standard has none. */
function useZoneControl(zoneId: string) {
  const standard = zoneId.startsWith("standard-");
  const live = useLiveDispatchControls(standard ? [] : [zoneId]);
  const slice = useSlice<DispatchBook>(DISPATCH_KEY, emptyDispatchBook());
  if (standard) return null;
  if (live) {
    const row = live.byZone.get(zoneId);
    return row ? { paused: row.paused, mode: row.mode } : null;
  }
  return normalizeDispatchBook(slice.value).control[zoneId] ?? null;
}

/** What will happen: the timeline when nobody accepts, computed from the zone's values (changes show at once). */
export function WhatWillHappenCard({ zone }: { zone: ZoneDispatch }) {
  const override = overrideLine(zone, useZoneControl(zone.zoneId));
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
      {override ? <p className="dx-note warn" role="status" data-testid="dispatch-override">{say(override)}</p> : null}
    </Card>
  );
}
