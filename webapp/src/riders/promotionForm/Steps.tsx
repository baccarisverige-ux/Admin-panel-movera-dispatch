import { tr } from "../../i18n";
import { FIXTURE_GROUPS, FIXTURE_RIDE_TYPES, type FixtureGroup } from "./fixtures.ts";
import { PickedRiders } from "./PickedRiders.tsx";
import type { PromotionDraft, Problem, Who } from "./model.ts";
import { formatMoney } from "../../markets/markets.ts";
import { Choice, Field, MoneyInput, NumberInput, ThreeLanguages, problemOf } from "./fields.tsx";

/** Steps 1-5 of the promotion form (Name, Who, Discount, Limits, Dates). Steps 6-8 are in their own files. */
export type StepProps = {
  draft: PromotionDraft; set: (patch: Partial<PromotionDraft>) => void; problems: readonly Problem[]; digits: number; can: (a: "chooseEveryone" | "changeBudget" | "saveDraft" | "editColours") => boolean;
  /** Mounted form (b4): a promotion that has started keeps who, discount, limits and the start date as they are. */
  locked?: boolean;
  /** The real ride types, groups and riders; the fixtures when not given. `groups: null` = groups are not connected here. */
  rideTypes?: readonly { id: string; name: string }[];
  groups?: readonly FixtureGroup[] | null;
  riders?: readonly { id: string; name: string }[];
};

export function StepName({ draft, set, problems, can }: StepProps) {
  const off = !can("saveDraft");
  return (
    <>
      <ThreeLanguages label={tr("Name")} field="name" value={draft.name} onChange={(name) => set({ name })} problems={problems} disabled={off} />
      <ThreeLanguages label={tr("Text riders see")} field="riderText" value={draft.riderText} onChange={(riderText) => set({ riderText })} problems={problems} disabled={off} />
    </>
  );
}

export function StepWho({ draft, set, problems, can, locked, groups = FIXTURE_GROUPS, riders = [] }: StepProps) {
  const kind = draft.who.kind;
  const off = !can("saveDraft") || Boolean(locked);
  const choose = (k: Who["kind"]) => set({ who: k === "everyone" ? { kind: "everyone" } : k === "group" ? { kind: "group", groupId: "" } : { kind: "picked", riderIds: [] } });
  return (
    <>
      <Choice value={kind} onChange={choose} disabled={off} options={[
        { id: "everyone", label: tr("Everyone"), disabled: !can("chooseEveryone") },
        { id: "group", label: tr("A group"), disabled: groups === null },
        { id: "picked", label: tr("Picked riders") },
      ]} />
      {draft.who.kind === "group" ? (
        <Field label={tr("Group")} problem={problemOf(problems, "who.groupId")}>
          <select value={draft.who.groupId} disabled={off} onChange={(e) => set({ who: { kind: "group", groupId: e.target.value } })}>
            <option value="">{tr("Choose a group")}</option>
            {(groups ?? []).map((g) => <option key={g.id} value={g.id}>{tr("{0} · {1} riders", [g.name, g.riders.toLocaleString("sv-SE")])}</option>)}
          </select>
        </Field>
      ) : null}
      {draft.who.kind === "picked" ? <PickedRiders riders={riders} picked={draft.who.riderIds} disabled={off} problem={problemOf(problems, "who.riderIds")} onChange={(riderIds) => set({ who: { kind: "picked", riderIds } })} /> : null}
      {draft.who.kind === "everyone" ? <p className="pf-note">{tr("Everyone needs a total budget (step 4).")}</p> : null}
      {draft.who.kind === "everyone" ? <p className="pf-note" data-testid="promotion-everyone-blocks"><b>{tr("While this runs, no other promotion can be saved or started in this country.")}</b></p> : null}
      {groups === null ? <p className="pf-note">{tr("Groups are not connected here yet. Choose Everyone or Picked riders.")}</p> : null}
    </>
  );
}

export function StepDiscount({ draft, set, problems, digits, can, locked, rideTypes = FIXTURE_RIDE_TYPES }: StepProps) {
  const d = draft.discount;
  const off = !can("saveDraft") || Boolean(locked);
  const toggle = (id: string) => set({ discount: { ...d, rideTypes: d.rideTypes.includes(id) ? d.rideTypes.filter((x) => x !== id) : [...d.rideTypes, id] } });
  return (
    <div className="pf-grid">
      <NumberInput label={tr("Percent")} suffix="%" value={d.percent || null} disabled={off} onChange={(n) => set({ discount: { ...d, percent: n ?? 0 } })} problem={problemOf(problems, "discount.percent")} />
      <MoneyInput label={tr("Max discount per ride (required)")} digits={digits} valueMinor={d.maxPerRideMinor} disabled={off} onChange={(m) => set({ discount: { ...d, maxPerRideMinor: m } })} problem={problemOf(problems, "discount.maxPerRideMinor")} />
      <MoneyInput label={tr("Min fare")} digits={digits} valueMinor={d.minFareMinor} disabled={off} onChange={(m) => set({ discount: { ...d, minFareMinor: m ?? 0 } })} />
      <Field label={tr("Ride types")} problem={problemOf(problems, "discount.rideTypes")}>
        <span className="pf-choice">
          {rideTypes.map((t) => (
            <button data-command="admin.riders.promoEdit" key={t.id} type="button" disabled={off} aria-pressed={d.rideTypes.includes(t.id)} className={d.rideTypes.includes(t.id) ? "pf-chip on" : "pf-chip"} onClick={() => toggle(t.id)}>{t.name}</button>
          ))}
        </span>
      </Field>
      <p className="pf-note pf-wide" data-testid="promotion-cap-rule">
        <b>{d.maxPerRideMinor !== null && d.maxPerRideMinor > 0
          ? tr("Never more than {0} per ride, and never more than Movera's commission on the ride.", [formatMoney(d.maxPerRideMinor, draft.country)])
          : tr("Type the max discount per ride. Movera never pays more than its commission on the ride.")}</b>
        {" "}{tr("Movera never pays from its own pocket: the discount is the smallest of the percent of the fare, the max per ride, and Movera's commission on that ride.")}
      </p>
      <p className="pf-note pf-wide">{tr("Percent only. Never on tips or fees. One discount per ride.")}</p>
    </div>
  );
}

export function StepLimits({ draft, set, problems, digits, can, locked }: StepProps) {
  const l = draft.limits;
  const off = !can("saveDraft") || Boolean(locked);
  return (
    <div className="pf-grid">
      <NumberInput label={tr("Rides per rider")} value={l.ridesPerRider} disabled={off} onChange={(n) => set({ limits: { ...l, ridesPerRider: n } })} problem={problemOf(problems, "limits.ridesPerRider")} />
      <MoneyInput label={tr("Total budget")} digits={digits} valueMinor={l.totalBudgetMinor} disabled={off || !can("changeBudget")} onChange={(m) => set({ limits: { ...l, totalBudgetMinor: m } })} problem={problemOf(problems, "limits.totalBudgetMinor")} />
      <NumberInput label={tr("Max riders")} value={l.maxRiders} disabled={off} onChange={(n) => set({ limits: { ...l, maxRiders: n } })} problem={problemOf(problems, "limits.maxRiders")} />
      <NumberInput label={tr("Min ride distance")} suffix="km" value={l.minDistanceKm} disabled={off} onChange={(n) => set({ limits: { ...l, minDistanceKm: n ?? 0 } })} />
      <p className="pf-note pf-wide">{tr("Required against fraud. No discount when rider and driver share an account, phone or device. Pauses by itself when the budget is used.")}</p>
    </div>
  );
}

export function StepDates({ draft, set, problems, can, locked }: StepProps) {
  const off = !can("saveDraft");
  return (
    <div className="pf-grid">
      <Field label={tr("Starts")} problem={problemOf(problems, "dates.start")}><input type="date" disabled={off || Boolean(locked)} value={draft.dates.start} onChange={(e) => set({ dates: { ...draft.dates, start: e.target.value } })} /></Field>
      <Field label={tr("Ends")} problem={problemOf(problems, "dates.end")}><input type="date" disabled={off} value={draft.dates.end} onChange={(e) => set({ dates: { ...draft.dates, end: e.target.value } })} /></Field>
      <p className="pf-note pf-wide">{tr("Zone local time. A scheduled ride gets the discount only if the promotion runs at pickup.")}</p>
    </div>
  );
}
