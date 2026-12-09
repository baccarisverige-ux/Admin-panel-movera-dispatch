import { tr } from "../../i18n";
import { formatMoney, type MarketId } from "../../markets/markets.ts";
import { FIXTURE_RESULTS } from "./fixtures.ts";
import { resultsRows } from "./results.ts";

/** Results tab (fixture numbers until the engine routes exist): per promotion, for the country at the top. */
export function ResultsTable({ country }: { country: MarketId }) {
  const rows = resultsRows(FIXTURE_RESULTS);
  const n = (v: number) => v.toLocaleString("sv-SE");
  return (
    <div className="pf-scroll"><table className="pf-review">
      <thead>
        <tr><th>{tr("Promotion")}</th><th>{tr("Riders reached")}</th><th>{tr("Rides with a discount")}</th><th>{tr("Discount paid by Movera")}</th><th>{tr("Budget left")}</th><th>{tr("Home card views")}</th><th>{tr("Home card taps")}</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}><td>{r.name}</td><td>{n(r.reached)}</td><td>{n(r.rides)}</td><td>{formatMoney(r.discountPaidMinor, country)}</td><td>{formatMoney(r.budgetLeftMinor, country)}</td><td>{n(r.views)}</td><td>{n(r.taps)}</td></tr>
        ))}
      </tbody>
    </table></div>
  );
}
