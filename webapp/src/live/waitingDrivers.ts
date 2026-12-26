import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DemoRecord } from "../api/seed";
import { useMarketScope } from "../markets/useMarketScope";
import { readAllPages } from "./allPages";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { listQueryOf, subscribeLists } from "./liveLists";
import { driverRecord } from "./recordMappers";
import type { LiveClient } from "./session";
import type { Driver, Page } from "./types";
import { zoneFilterOf } from "./zoneFilter";

/** An account that is not active yet: the two states the Onboarding queue is about. */
const WAITING = ["pending", "on_hold"];

const NOBODY: DemoRecord[] = [];

export type Waiting = { rows: DemoRecord[]; /** More rows on the server than were read; else 0. */ unread: number };

/** Every waiting account, page after page to the end. Only a list that stopped early asks the server for its count. */
export async function readWaiting(client: LiveClient, query: string): Promise<Waiting> {
  const { items, cut } = await readAllPages<Driver>(client, `/admin/drivers?${query}&limit=100`);
  const total = cut ? (await client.json<Page<Driver> & { total?: number }>(`/admin/drivers?${query}&limit=1`)).total ?? items.length : items.length;
  return { rows: items.map((row) => driverRecord(row)), unread: Math.max(0, total - items.length) };
}

/** The Onboarding queue's own read: the server's accountStatus filter, inside the page's zones, search and status. */
export function useWaitingDrivers() {
  const live = useLiveSessionMaybe();
  const filter = zoneFilterOf(useMarketScope(null).effective);
  const list = useSyncExternalStore(subscribeLists, () => listQueryOf("drivers"), () => listQueryOf("drivers"));
  const statuses = WAITING.filter((status) => !list.status || list.status === status);
  const query = new URLSearchParams([...statuses.map((status) => ["accountStatus", status]), ...(list.q ? [["q", list.q]] : []), ...filter.params]).toString();
  const on = Boolean(live && statuses.length && !filter.denied);
  const read = useQuery({ queryKey: ["records", "drivers", "waiting", query], queryFn: () => readWaiting(live!.client, query), enabled: on });
  return { rows: (on ? read.data?.rows : undefined) ?? NOBODY, unread: on ? read.data?.unread ?? 0 : 0, loading: on && read.isPending, error: on && !read.data ? read.error : null, refetch: read.refetch };
}
