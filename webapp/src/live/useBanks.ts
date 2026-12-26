import { useInfiniteQuery } from "@tanstack/react-query";
import { ApiError } from "../api/httpClient";
import { useMarketScope } from "../markets/useMarketScope";
import { BANK_CHECK_RIGHT, BANK_LIST_KEY, readBanks, type BankFilter, type BankPage } from "./bankCheck";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { zoneFilterOf } from "./zoneFilter";

const NOTHING: BankPage = { items: [], counts: { waiting: 0, approved: 0, notApproved: 0, rejected: 0, all: 0 }, nextCursor: null };

/** GET /admin/bank-reviews for the country and zones picked at the top; asked only with the right to check papers. */
export function useBanks(filter: BankFilter) {
  const session = useLiveSessionMaybe();
  const zones = zoneFilterOf(useMarketScope().effective);
  return useInfiniteQuery({
    queryKey: [...BANK_LIST_KEY, filter, zones.denied ? "denied" : new URLSearchParams(zones.params).toString()],
    queryFn: ({ pageParam }) => (zones.denied ? Promise.resolve(NOTHING) : readBanks(session!.client, filter, zones.params, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Boolean(session?.can(BANK_CHECK_RIGHT)),
    retry: false,
  });
}

/** The tab Banks: not without the right, not on a server that has no such list; its number = the banks that wait. */
export function useBanksTab(): { possible: boolean; shown: boolean; waiting: number | null } {
  const allowed = Boolean(useLiveSessionMaybe()?.can(BANK_CHECK_RIGHT));
  const list = useBanks("waiting");
  const older = list.error instanceof ApiError && list.error.status === 404;
  const possible = allowed && !older;
  return { possible, shown: possible && (list.data !== undefined || list.error !== null), waiting: list.data?.pages[0]?.counts.waiting ?? null };
}
