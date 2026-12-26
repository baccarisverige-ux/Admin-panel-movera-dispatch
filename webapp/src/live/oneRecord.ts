import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../api/httpClient";
import type { DemoRecord } from "../api/seed";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { readUncounted } from "./listTotalParam";
import { driverRecord, fleetRecord, ownerRecord, riderRecord, vehicleRecord } from "./recordMappers";
import type { LiveClient } from "./session";
import type { Driver, Fleet, Page, Rider, Vehicle } from "./types";

/**
 * One rider, car or fleet owner by id, for a page whose loaded list does not hold it (the lists load the first rows
 * only). The server has no read of one rider or one car, so its search is asked and only the row with exactly this id is
 * taken. null = the server answered and has no such one; an error is an error, never "not found".
 */
export type OneKind = "rider" | "vehicle" | "owner";
export type One = { record: DemoRecord; /** A fleet owner: their fleet and their own account. */ fleet?: DemoRecord; account?: DemoRecord };

const orNull = (error: unknown): null => {
  if (error instanceof ApiError && error.status === 404) return null;
  throw error;
};

async function searched<T>(client: LiveClient, route: string, id: string, idOf: (row: T) => string): Promise<T | undefined> {
  return (await readUncounted<Page<T>>(client, `${route}?${new URLSearchParams({ q: id })}`)).items.find((row) => idOf(row) === id);
}

/** The page's id is the owner's driver id: his account names his fleet; it counts only when that fleet is his. */
async function readOwner(client: LiveClient, id: string): Promise<One | null> {
  const driver = await client.json<Driver>(`/admin/drivers/${encodeURIComponent(id)}`).catch(orNull);
  if (!driver?.fleet) return null;
  const view = await client.json<{ fleet: Fleet }>(`/admin/fleets/${encodeURIComponent(driver.fleet.fleetId)}`).catch(orNull);
  if (view?.fleet.ownerDriverId !== id) return null;
  const zoneId = view.fleet.zoneId ?? driver.zoneIds[0] ?? "";
  return { record: ownerRecord(view.fleet, zoneId), fleet: fleetRecord(view.fleet, zoneId), account: driverRecord(driver) };
}

export async function readOne(client: LiveClient, kind: OneKind, id: string): Promise<One | null> {
  if (kind === "owner") return readOwner(client, id);
  if (kind === "rider") {
    const row = await searched<Rider>(client, "/admin/riders", id, (rider) => rider.riderId);
    return row ? { record: riderRecord(row) } : null;
  }
  const row = await searched<Vehicle>(client, "/admin/vehicles", id, (car) => car.vehicleId);
  return row ? { record: vehicleRecord(row, new Map()) } : null;
}

/** `needed`: the page's list has answered (or failed) and does not hold the id. Reads nothing before that, or in the demo. */
export function useOneRecord(kind: OneKind, id: string, needed: boolean) {
  const live = useLiveSessionMaybe();
  const on = Boolean(live && needed && id);
  const query = useQuery({ queryKey: ["records", kind === "owner" ? "fleetOwners" : `${kind}s`, "one", id], queryFn: () => readOne(live!.client, kind, id), enabled: on, retry: false });
  return { one: on ? query.data ?? undefined : undefined, loading: on && query.isPending, error: on ? query.error : null, refetch: query.refetch };
}
