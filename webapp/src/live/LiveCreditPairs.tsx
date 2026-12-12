import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { tr, trx } from "../i18n";
import { useSession } from "../auth/SessionContext";
import { market } from "../markets/markets";
import { allowedCountries } from "../markets/scope";
import { useMarketScope } from "../markets/useMarketScope";
import { useLiveSession } from "./LiveSessionContext";
import { liveMoney } from "./format";
import { DateText, ErrorLine } from "./ui";
import { PAIRS_DEFAULT_WEEKS, PAIRS_MAX_WEEKS, PAIRS_PAGE_LIMIT, PAIRS_PATH, PAIR_COLUMNS, PAIR_COLUMN_LABEL, PAIR_THRESHOLD, pairsProblem, pairsQuery, type CreditPairPage, type PairsFilter } from "./creditPairs";

/**
 * v0.18.209 owner D6 (contract.json#moveraCredit.pairs): Finance › Rider–driver pairs. The server's list of rider-driver
 * pairs that finished many trips together in one payout week: account ids, counts and money only (no name, no phone).
 * Country (starts as the one picked at the top), period (empty = the last 4 payout weeks, at most 26 weeks) and the
 * number of trips (empty = the country's own setting). One read per page; no polling. The report only shows.
 */
export function LiveCreditPairs() {
  const { client } = useLiveSession();
  const { agent } = useSession();
  const scope = useMarketScope();
  const countries = allowedCountries(agent?.scope ?? { zones: "all" });
  const [picked, setPicked] = useState<string | null>(null);
  const country = picked && (countries as string[]).includes(picked) ? picked : scope.market.id;
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [minTripsText, setMinTripsText] = useState("");
  const filter: PairsFilter = { country, fromDay, toDay, minTripsText };
  const problem = pairsProblem(filter);
  const query = problem ? "" : pairsQuery(filter);
  const list = useInfiniteQuery({
    queryKey: ["live", "credit-pairs", query],
    enabled: !problem,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => client.json<CreditPairPage>(`${PAIRS_PATH}?${pairsQuery(filter, { cursor: pageParam, limit: PAIRS_PAGE_LIMIT })}`),
    getNextPageParam: (last) => last.nextCursor ?? null,
  });
  const first = list.data?.pages[0];
  const rows = (list.data?.pages ?? []).flatMap((page) => page.items);
  const problemText = problem === "threshold" ? tr("Type a whole number from {0} to {1}.", [PAIR_THRESHOLD.min, PAIR_THRESHOLD.max])
    : problem === "both_dates" ? tr("Pick both dates, or none for the last {0} payout weeks.", [PAIRS_DEFAULT_WEEKS])
    : problem === "invalid_period" ? tr("The period is not valid: From must be before To, and at most 26 weeks.") : "";

  return (
    <div className="live-credit-pairs" data-testid="live-credit-pairs">
      <p className="dx-calm" role="note" data-testid="credit-pairs-note">{tr("This report only shows. It never blocks a trip or a Movera promotion; the weekly limit per driver does that.")}</p>
      <div className="dx-filters di-controls no-print">
        <label>{tr("Country")}{/* info-skip: a report filter, not a setting */}
          <select aria-label={tr("Country")} data-testid="credit-pairs-country" value={country} onChange={(event) => setPicked(event.target.value)}>
            {countries.map((id) => <option key={id} value={id}>{trx(market(id).name)}</option>)}
          </select>
        </label>
        <label>{tr("From")}{/* info-skip: a report filter, not a setting */}
          <input type="date" aria-label={tr("From")} data-testid="credit-pairs-from" value={fromDay} onChange={(event) => setFromDay(event.target.value)} />
        </label>
        <label>{tr("To")}{/* info-skip: a report filter, not a setting */}
          <input type="date" aria-label={tr("To")} data-testid="credit-pairs-to" value={toDay} onChange={(event) => setToDay(event.target.value)} />
        </label>
        <label>{tr("Trips together in one week, at least")}{/* info-skip: a report filter, not a setting */}
          <input type="number" min={PAIR_THRESHOLD.min} max={PAIR_THRESHOLD.max} step={1} placeholder={tr("Country setting")} aria-label={tr("Trips together in one week, at least")} data-testid="credit-pairs-min-trips" value={minTripsText} onChange={(event) => setMinTripsText(event.target.value)} />
        </label>
      </div>
      <p className="op-help">{tr("No dates: the last {0} payout weeks. At most {1} weeks. No number: the country's own setting (Payouts › Movera discount credit).", [PAIRS_DEFAULT_WEEKS, PAIRS_MAX_WEEKS])}</p>
      {problemText ? <p className="state-line live-error" role="alert" data-testid="credit-pairs-problem">{problemText}</p> : null}
      {!problem && list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : null}
      {!problem && list.isLoading ? <p className="state-line">{tr("Loading…")}</p> : null}
      {!problem && first ? (
        <p className="state-line" data-testid="credit-pairs-period">
          {tr("Period")}: <DateText value={first.from} /> – <DateText value={first.to} /> · {tr("{0} trips together or more in one payout week", [first.threshold])}
        </p>
      ) : null}
      {!problem && !list.isLoading && !list.error && rows.length === 0 ? <p className="state-line" data-testid="credit-pairs-empty">{tr("No rider and driver rode together that often in this period.")}</p> : null}
      {!problem && rows.length ? (
        <div className="table-wrap">
          <table className="data-table di-table" data-testid="credit-pairs-table">
            <thead>
              <tr>{PAIR_COLUMNS.map((column) => <th key={column} scope="col" className={column === "riderId" || column === "driverId" || column === "firstAt" || column === "lastAt" ? undefined : "num"}>{trx(PAIR_COLUMN_LABEL[column])}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.riderId}|${row.driverId}`} data-pair={`${row.riderId}|${row.driverId}`}>
                  <td>{row.riderId}</td>
                  <td>{row.driverId}</td>
                  <td className="num">{row.trips}</td>
                  <td className="num">{row.creditTrips}</td>
                  <td className={`num${row.credit.amountMinor < 0 ? " minus" : ""}`}>{liveMoney(row.credit)}</td>
                  <td className="num">{row.weeksOver}</td>
                  <td><DateText value={row.firstAt} /></td>
                  <td><DateText value={row.lastAt} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.hasNextPage ? <button data-command="admin.server.loadMore" type="button" className="secondary-btn no-print" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tr("Load more")}</button> : null}
        </div>
      ) : null}
    </div>
  );
}
