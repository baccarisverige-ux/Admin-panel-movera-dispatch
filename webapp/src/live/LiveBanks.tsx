import { useState } from "react";
import { statusLabel } from "../domain/labels";
import { tr, trx } from "../i18n";
import { isMarketId, market } from "../markets/markets";
import { BANK_FILTERS, countOf, type BankFilter } from "./bankCheck";
import { documentTypeName } from "./format";
import { BankDetailsButton } from "./LiveBankCheck";
import { DateText, ErrorLine, LoadMore } from "./ui";
import { useBanks } from "./useBanks";

const LABELS = { waiting: "Waiting", approved: "Approved", not_approved: "Not approved", rejected: "Rejected", all: "All" } as const;

/** Drivers, Banks (owner 2026-12-26, picture bank-list-2): the drivers' banks by state, and the same "Bank details" window as in Documents. */
export function LiveBanks() {
  const [filter, setFilter] = useState<BankFilter>("waiting");
  const list = useBanks(filter);
  const waiting = useBanks("waiting");
  const counts = (list.data ?? waiting.data)?.pages[0]?.counts;
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <div className="fd-toolbar">
        <div className="fd-views" role="group" aria-label={tr("Banks")}>
          {BANK_FILTERS.map((one) => (
            <button key={one} type="button" data-command="admin.table.filter" className={filter === one ? "fd-view active" : "fd-view"} aria-pressed={filter === one} aria-label={tr(LABELS[one])} onClick={() => setFilter(one)}>
              {tr(LABELS[one])}{counts ? <span>{countOf(counts, one)}</span> : null}
            </button>
          ))}
        </div>
      </div>
      <section className="panel" aria-label={tr("Banks")}>
        {list.isLoading ? <p className="state-line">{tr("Loading.")}</p>
          : !list.data ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} />
          : items.length === 0 ? <p className="dx-calm">{tr("No drivers match.")}</p> : (
            <div className="table-wrap">
              <table className="live-table" data-testid="bank-reviews-table">
                <thead><tr><th>{tr("Driver")}</th><th>{tr("Country")}</th><th>{tr("Bank statement")}</th><th>{tr("Waiting since")}</th><th>{tr("Actions")}</th></tr></thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={row.driverId} data-bank={row.driverId}>
                      <td>{row.name}</td>
                      <td>{isMarketId(row.country) ? trx(market(row.country).name) : row.country}</td>
                      <td>{row.statement === "clear" ? tr("Clear bank statement") : statusLabel(row.statement === "none" ? "missing" : row.statement, "documentStatus")}</td>
                      <td><DateText value={row.waitingSince} /></td>
                      <td><span className="live-actions"><BankDetailsButton driverId={row.driverId} name={documentTypeName("bank_statement", undefined, row.country)} className="link-action" /></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        {list.data && list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : null}
        {list.hasNextPage ? <LoadMore hasMore loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} /> : null}
      </section>
    </>
  );
}
