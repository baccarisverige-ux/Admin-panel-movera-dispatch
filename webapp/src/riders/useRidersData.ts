import { useEffect, useMemo, useState } from "react";
import { useRecords, useRiders, useSlice } from "../api/hooks";
import { rideRequests } from "../dashboard/riders";
import { useOneRecord } from "../live/oneRecord";
import { CARE_KEY, emptyRiderCare, normalizeCare } from "./care";
import { ridersReadOptions } from "./ridersReads";
import { buildRows, type Period } from "./segments";

/** Riders of the chosen country and zones, with everything the list and the rider page need. */
/** `enabled: false` reads nothing (Q132: the live alert bar needs no rider data). */
export function useRidersData(period: Period, scope?: string | null, options: { enabled?: boolean; /** The rider page: this rider is read by id when the loaded list does not hold them. */ riderId?: string } = {}) {
  const reads = ridersReadOptions(options);
  const riders = useRiders(scope ?? null, reads.riders);
  const one = useOneRecord("rider", options.riderId ?? "", Boolean(options.riderId) && !riders.isLoading && !riders.data?.some((rider) => rider.id === options.riderId));
  const everyRider = useMemo(() => (one.one ? [...(riders.data ?? []), one.one.record] : riders.data ?? []), [riders.data, one.one]);
  const trips = useRecords("trips", scope, reads.trips);
  const drivers = useRecords("drivers", undefined, reads.drivers);
  const tickets = useRecords("tickets", undefined, reads.tickets);
  const careSlice = useSlice<unknown>(CARE_KEY, emptyRiderCare(), reads.care);
  const care = useMemo(() => normalizeCare(careSlice.value), [careSlice.value]);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 60_000) * 60_000);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Math.floor(Date.now() / 60_000) * 60_000), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const waiting = useMemo(() => new Set(rideRequests(trips.data ?? [], riders.data ?? []).map((request) => request.riderId).filter((id): id is string => Boolean(id))), [trips.data, riders.data]);
  const driverList = useMemo(() => (drivers.data ?? []).map((row) => ({ id: row.id, name: row.name, zoneId: row.zoneId })), [drivers.data]);
  const rows = useMemo(() => buildRows(everyRider, care, now, period, waiting, driverList), [everyRider, care, now, period, waiting, driverList]);
  return { rows, care, careSlice, now, loading: riders.isLoading || careSlice.loading, error: riders.isError, refetch: riders.refetch, tickets, one };
}
