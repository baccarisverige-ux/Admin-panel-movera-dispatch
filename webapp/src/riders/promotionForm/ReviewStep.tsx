import { tr } from "../../i18n";
import { formatMoney, type MarketId } from "../../markets/markets.ts";
import { FIXTURE_GROUPS, FIXTURE_RIDE_TYPES } from "./fixtures.ts";
import type { PromotionDraft } from "./model.ts";
import { worstCaseCost } from "./WorstCaseCost.ts";

/** Review (mockup promo-admin-review-results-v2): one line per step and the worst-case cost. */
export function ReviewStep({ draft, country }: { draft: PromotionDraft; country: MarketId }) {
  const money = (minor: number | null) => (minor === null ? "—" : formatMoney(minor, country));
  const cost = worstCaseCost(draft, FIXTURE_GROUPS);
  const who = draft.who;
  const group = who.kind === "group" ? FIXTURE_GROUPS.find((g) => g.id === who.groupId) : undefined;
  const whoText = who.kind === "everyone" ? tr("Everyone") : who.kind === "picked" ? tr("{0} picked riders", [who.riderIds.length]) : group ? tr("Group “{0}” · {1} riders", [group.name, group.riders.toLocaleString("sv-SE")]) : "—";
  const types = draft.discount.rideTypes.map((id) => FIXTURE_RIDE_TYPES.find((t) => t.id === id)?.name ?? id).join(", ");
  const code = draft.code;
  const rows: [string, string][] = [
    [tr("Name"), draft.name.en || "—"],
    [tr("Who"), whoText],
    [tr("Discount"), tr("{0}% off, max {1} per ride, min fare {2}, {3}", [draft.discount.percent, money(draft.discount.maxPerRideMinor), money(draft.discount.minFareMinor), types || "—"])],
    [tr("Limits"), tr("{0} rides per rider · total budget {1}", [draft.limits.ridesPerRider ?? "—", money(draft.limits.totalBudgetMinor)])],
    [tr("Dates"), `${draft.dates.start || "—"} – ${draft.dates.end || "—"}`],
    [tr("Code"), code.type === "shared" ? code.code || "—" : code.type === "perRider" ? tr("One code per rider") : tr("No code (automatic)")],
    [tr("Home screen"), draft.home.show ? tr("On · designs shown: {0} of {1}", [draft.home.designs.filter((d) => d.on).length, draft.home.designs.length]) : tr("Off")],
  ];
  const detail = cost.uncappedMinor !== null
    ? tr("{0} riders × {1} rides × {2} = {3}.", [cost.reach?.toLocaleString("sv-SE") ?? "—", draft.limits.ridesPerRider ?? "—", money(draft.discount.maxPerRideMinor), money(cost.uncappedMinor)]) + (cost.cappedByBudget ? " " + tr("Capped by budget: {0}.", [money(draft.limits.totalBudgetMinor)]) : "")
    : tr("Riders not known: the total budget is the most it can cost.");
  return (
    <div className="pf-scroll"><table className="pf-review">
      <thead><tr><th>{tr("Item")}</th><th>{tr("Value")}</th></tr></thead>
      <tbody>
        {rows.map(([item, value]) => <tr key={item}><td>{item}</td><td>{value}</td></tr>)}
        <tr className="pf-cost">
          <td><b>{tr("Worst-case cost")}</b></td>
          <td>
            <b>{money(cost.cappedByBudget ? cost.worstMinor : cost.uncappedMinor)}</b>
            <span className="pf-hint">{detail} {tr("Paid by Movera, driver earnings unchanged.")}</span>
          </td>
        </tr>
      </tbody>
    </table></div>
  );
}
