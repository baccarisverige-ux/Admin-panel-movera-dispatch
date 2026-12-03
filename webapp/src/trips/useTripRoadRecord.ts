import { useQuery } from "@tanstack/react-query";
import { useAdminApi } from "../api/AdminApiContext";
import type { DemoRecord } from "../api/seed.ts";
import { isLiveData } from "../live/realData.ts";
import { withRoadRecord } from "./roadRecord.ts";

export function useTripRoadRecord(trip: DemoRecord | null | undefined): DemoRecord | null | undefined {
  const api = useAdminApi();
  const id = trip?.id ?? "";
  const read = useQuery({
    queryKey: ["trip-road-record", id],
    queryFn: () => (api.trip ? api.trip(id) : Promise.resolve(null)),
    enabled: Boolean(id) && isLiveData() && Boolean(api.trip),
    staleTime: 15_000,
  });
  return withRoadRecord(trip, read.data as DemoRecord | null | undefined);
}
