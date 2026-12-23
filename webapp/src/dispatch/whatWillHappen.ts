import { modeLabel } from "./rules/checks.ts";
import type { OfferMode, ZoneDispatch } from "./rules";

/**
 * v0.18.190 (owner 2026-11-29 "Add only to current admin screen what would happen ... Also add overview of each
 * fonctionnalites selected", 2026-11-30 "Yes, build"): the Overview chips and the "What will happen" timeline of
 * Admin › Dispatch › Radar · Exclusive. Pure functions of the zone draft; they follow the server's planRound
 * (movera-server src/dispatch/engine.ts) when every driver lets the offer pass and there are always new drivers.
 * Texts are English keys with {0} arguments; the screen translates them (tr).
 */

export type Text = { key: string; args?: (string | number)[] };
export type HappenKind = "exclusive" | "radar" | "both" | "repeat" | "nearby" | "end";
export type Happen = { atSec: number | null; kind: HappenKind; title: Text; detail: Text };

const stepsOf = (zone: ZoneDispatch, mode: OfferMode) => (zone[mode].steps?.length ? zone[mode].steps! : zone.radius.steps);
const kmText = (list: number[]) => list.join(" → ");

/** The mode a new ride starts in when the zone is calm (null = no mode on). Mirrors engine.startOf without Live / time rules. */
export function startModeOf(zone: ZoneDispatch): { mode: OfferMode; pending?: "both" | "byDistance" } | null {
  const choice = zone.start.mode;
  if ((choice === "radar" || choice === "exclusive") && zone[choice].on) return { mode: choice };
  if ((choice === "both" || choice === "byDistance") && zone.radar.on && zone.exclusive.on) return { mode: "exclusive", pending: choice };
  if (zone.choose.how === "auto" && zone.radar.on && zone.exclusive.on) return { mode: "exclusive" };
  if (zone[zone.choose.main].on) return { mode: zone.choose.main };
  return zone.radar.on ? { mode: "radar" } : zone.exclusive.on ? { mode: "exclusive" } : null;
}

/** Who comes back after a pass, how, and when (one sentence), or the "never" sentence. */
export function comebackText(zone: ZoneDispatch): Text {
  const r = zone.reoffer;
  if (!r.afterExclusive && !r.afterRadar) return { key: "Drivers who said no never get it again" };
  const who = r.afterExclusive && r.afterRadar ? "Drivers who said no" : r.afterExclusive ? "Drivers who said no to an Exclusive" : "Drivers who said no on Radar";
  const how = r.as === "radar" ? "come back on Radar" : r.as === "exclusive" ? "come back as Exclusive" : "may come back";
  const others = r.othersFirst.on ? r.othersFirst.drivers : 0;
  const wait = r.waitSeconds;
  if (others && wait) return { key: `${who} ${how} after {0} other drivers and {1} s`, args: [others, wait] };
  if (others) return { key: `${who} ${how} after {0} other drivers`, args: [others] };
  if (wait) return { key: `${who} ${how} after {0} s`, args: [wait] };
  return { key: `${who} ${how}` };
}

/** The Overview chips: what is on and its values, in the order a ride meets them. */
export function overviewOf(zone: ZoneDispatch): Text[] {
  const start = startModeOf(zone);
  const chips: Text[] = [];
  if (!start) return [{ key: "Radar and Exclusive are off: no offers go out" }];
  const first = start.pending === "both" ? "Both at the same time" : start.pending === "byDistance" ? "By distance ({0} km)" : start.mode === "radar" ? "Radar first" : "Exclusive first";
  chips.push({ key: first, args: start.pending === "byDistance" ? [zone.start.nearKm] : [] });
  if (zone.start.mode === "auto" && zone.choose.how === "auto" && zone.radar.on && zone.exclusive.on) chips.push({ key: "Radar first when busy ({0}+)", args: [zone.choose.radarAbove] });
  if (zone.exclusive.on) chips.push({ key: "Exclusive: {0} drivers, {1} s each, {2} km", args: [zone.exclusive.drivers, zone.exclusive.seconds, kmText(stepsOf(zone, "exclusive"))] });
  if (zone.radar.on) chips.push({ key: "Radar: {0} drivers, {1} s, {2} km", args: [zone.radar.drivers, zone.radar.seconds, kmText(stepsOf(zone, "radar"))] });
  if (!zone.radar.on) chips.push({ key: "Radar off" });
  if (!zone.exclusive.on) chips.push({ key: "Exclusive off" });
  chips.push(comebackText(zone));
  chips.push({ key: "Max {0} times per driver", args: [zone.reaskLimit] });
  if (zone.noDriverNearby.on) chips.push({ key: "No driver nearby after {0} min", args: [Math.round(zone.noDriverNearby.afterSec / 60)] });
  return chips;
}

/** The timeline when nobody accepts (always new drivers), following the server's steps. */
export function whatWillHappen(zone: ZoneDispatch): Happen[] {
  const start = startModeOf(zone);
  if (!start) return [{ atSec: 0, kind: "end", title: { key: "No offer" }, detail: { key: "Radar and Exclusive are off: no offers go out" } }];
  const out: Happen[] = [];
  const last = Math.max(zone.radar.on ? stepsOf(zone, "radar").length : 0, zone.exclusive.on ? stepsOf(zone, "exclusive").length : 0, 1) - 1;
  const kmAt = (mode: OfferMode, step: number) => { const s = stepsOf(zone, mode); return s[Math.min(step, s.length - 1)]!; };
  let t = 0;
  let cur: OfferMode = start.mode;
  let step = 0;
  let tried = 0;
  let next = 1;
  let repeat = false;
  const switched: OfferMode[] = [];
  if (start.pending === "byDistance") {
    out.push({ atSec: 0, kind: "both", title: { key: "Nearest driver within {0} km: Exclusive first, else Radar first", args: [zone.start.nearKm] }, detail: { key: "shown here as Exclusive first" } });
  } else if (start.pending === "both") {
    out.push({ atSec: 0, kind: "both", title: { key: "Exclusive to driver 1 and Radar to the next {0} at once", args: [zone.radar.drivers] }, detail: { key: "{0} km · {1} s", args: [kmAt("exclusive", 0), zone.exclusive.seconds] } });
    t = zone.exclusive.seconds;
    tried = 1;
    next = 2;
  }
  for (let guard = 0; guard < 40 && !repeat; guard++) {
    const widest = step >= last;
    if (cur === "radar") {
      const prev = out[out.length - 1];
      const km = kmAt("radar", step);
      if (prev && prev.kind === "radar" && prev.atSec !== null) prev.detail = { key: "{0} km · {1} s each step", args: [`${prev.detail.args?.[0]} → ${km}`, zone.radar.seconds] };
      else out.push({ atSec: t, kind: "radar", title: { key: "Radar to {0} drivers at once", args: [zone.radar.drivers] }, detail: { key: "{0} km · {1} s each step", args: [km, zone.radar.seconds] } });
      t += zone.radar.seconds;
      const then = zone.radar.then;
      if ((then === "widen" || then === "widen_then_exclusive") && !widest) step += 1;
      else if ((then === "exclusive" || then === "widen_then_exclusive") && zone.exclusive.on && !switched.includes("exclusive")) { switched.push("exclusive"); cur = "exclusive"; tried = 0; }
      else if (!widest) step += 1;
      else repeat = true;
      continue;
    }
    const left = zone.exclusive.drivers - tried;
    if (left > 0) {
      const km = kmAt("exclusive", step);
      out.push({ atSec: t, kind: "exclusive", title: left === 1 ? { key: "Exclusive to driver {0}", args: [next] } : { key: "Exclusive to drivers {0}–{1}, one at a time", args: [next, next + left - 1] }, detail: { key: "{0} km · {1} s each", args: [km, zone.exclusive.seconds] } });
      t += left * zone.exclusive.seconds;
      next += left;
      tried = zone.exclusive.drivers;
    }
    const then = zone.exclusive.then;
    if ((then === "widen" || then === "widen_then_radar") && !widest) { step += 1; tried = 0; }
    else if ((then === "radar" || then === "widen_then_radar") && zone.radar.on && !switched.includes("radar")) { switched.push("radar"); cur = "radar"; }
    else if (!widest) { step += 1; tried = 0; }
    else repeat = true;
  }
  const widestKm = Math.max(zone.radar.on ? kmAt("radar", last) : 0, zone.exclusive.on ? kmAt("exclusive", last) : 0);
  out.push({ atSec: t, kind: "repeat", title: { key: zone.radar.on ? "Repeat at {0} km: Radar to {1} drivers, Exclusive to new drivers" : "Repeat at {0} km: Exclusive to new drivers", args: zone.radar.on ? [widestKm, zone.radar.drivers] : [widestKm] }, detail: comebackText(zone) });
  if (zone.noDriverNearby.on) {
    const at = zone.noDriverNearby.afterSec;
    const nearby: Happen = { atSec: at, kind: "nearby", title: { key: "No driver nearby" }, detail: { key: "the rider is told once; the search goes on" } };
    const index = out.findIndex((h) => h.atSec !== null && h.atSec > at);
    if (index < 0) out.push(nearby);
    else out.splice(index, 0, nearby);
  }
  out.push({ atSec: null, kind: "end", title: { key: "End of the search" }, detail: { key: "A live ride searches until a driver accepts or the rider cancels; a booked ride stops after {0} min", args: [zone.radius.maxWaitMin] } });
  return out;
}

/** 0:00 style clock for the timeline. */
export function clock(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
}

/**
 * L-DISPATCH-CARD-OVERRIDES: what wins over this timeline on the server, before its steps (engine.ts startOf): a pause,
 * then a mode forced in Live, then a time rule while it runs (one that is on, with its mode on). Null = nothing.
 */
export function overrideLine(zone: ZoneDispatch, control: { paused: boolean; mode: OfferMode | null } | null): Text | null {
  if (control?.paused) return { key: "Dispatch is paused in this zone." };
  if (control?.mode) return { key: "Live forces {0} in this zone: this timeline does not apply until it is set back.", args: [modeLabel(control.mode)] };
  if (zone.choose.times.some((rule) => rule.on && zone[rule.mode].on)) return { key: "Time rules are on: while one runs, its mode wins over this timeline." };
  return null;
}
