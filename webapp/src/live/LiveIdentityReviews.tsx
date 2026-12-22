import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useRecords } from "../api/hooks";
import { tr, trx } from "../i18n";
import { isMarketId, market } from "../markets/markets";
import { failureKind, IDENTITY_REVIEWS_KEY, readReviews, reviewReasonText } from "./identityCheck";
import { useLiveSession } from "./LiveSessionContext";
import { DateText, ErrorLine, LoadMore } from "./ui";

/**
 * Job 33 (server note identity-check.md): "Identity checks to look at". The server's list, oldest first: driver, country,
 * reason, time. A click opens the driver's documents, where today's mark approves or rejects. The server sends only the
 * driver's id; the name comes from the drivers the panel has already read, else the id shows. No picture is kept.
 */
export function LiveIdentityReviews() {
  const { client, can } = useLiveSession();
  const drivers = useRecords("drivers", null, { enabled: can("drivers.read") });
  const list = useInfiniteQuery({
    queryKey: IDENTITY_REVIEWS_KEY,
    queryFn: ({ pageParam }) => readReviews(client, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: false,
  });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const kind = list.error && !list.data ? failureKind(list.error) : null;
  const nameOf = (driverId: string) => drivers.data?.find((row) => row.id === driverId)?.name || null;

  return (
    <section className="panel fn-panel zd-stack" aria-label={tr("Identity checks to look at")} data-testid="live-identity-reviews">
      <p className="dx-calm" role="note" data-testid="identity-reviews-no-picture">{tr("No picture of the scan is kept or shown here. Compare the driver's papers and profile photo, then decide.")}</p>
      {list.isLoading ? <p className="state-line">{tr("Loading.")}</p>
        : kind === "older_server" ? <p className="dx-calm" role="note" data-testid="identity-reviews-older">{tr("This server does not have the identity check yet. Nothing is on.")}</p>
        : kind === "off" ? <p className="dx-calm" role="note" data-testid="identity-reviews-off">{tr("The identity check is off in every country you cover. Turn it on in Settings, per country.")}</p>
        : kind === "error" ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} />
        : items.length === 0 ? <p className="dx-calm" data-testid="identity-reviews-empty">{tr("No identity check is waiting.")}</p> : (
          <div className="table-wrap">
            <table className="data-table" data-testid="identity-reviews-table">
              <thead><tr><th scope="col">{tr("Driver")}</th><th scope="col">{tr("Country")}</th><th scope="col">{tr("Reason")}</th><th scope="col">{tr("Time")}</th></tr></thead>
              <tbody>
                {items.map((row) => {
                  const name = nameOf(row.driverId);
                  return (
                    <tr key={row.sessionId} data-identity-review={row.driverId}>
                      <td><span className="live-actions"><Link className="link-action" to={`/drivers/${encodeURIComponent(row.driverId)}?tab=documents`}>{name ?? row.driverId}</Link>{name ? <> <small className="live-muted">{row.driverId}</small></> : null}</span></td>
                      <td>{isMarketId(row.country) ? trx(market(row.country).name) : row.country}</td>
                      <td>{trx(reviewReasonText(row.reason))}</td>
                      <td><DateText value={row.at} withTime /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      {list.data && list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.hasNextPage ? <LoadMore hasMore loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} /> : null}
    </section>
  );
}
