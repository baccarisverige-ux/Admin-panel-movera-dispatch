import { test } from "node:test";
import assert from "node:assert/strict";
import type { DemoRecord } from "../api/seed.ts";
import { rideCounts, scheduledRides } from "../dashboard/scheduled.ts";
import { noteEventForReads } from "./adminEvents.ts";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import { inView, readReservations, reservationsPath, type ServerReservation, type View } from "./reservations.ts";
import type { LiveClient } from "./session.ts";
import { NO_FILTER } from "./zoneFilter.ts";

/**
 * Dashboard › Work reads the "reservations" list. On live that list is the booked rides of Admin › Reservations: the
 * same read, so the two pages show the same rides, and the Dashboard's clock adds no full read of its own.
 */
type Trip = ServerReservation & Record<string, unknown>;
const NOW = Date.now();
const booked = (id: string, over: Record<string, unknown> = {}): Trip => ({
  tripId: id, status: "requested", version: 4, kind: "scheduled", zoneId: "Z001", categoryId: "xl", riderId: "rid_1",
  scheduledAt: new Date(NOW + 30 * 60_000).toISOString(), createdAt: new Date(NOW - 86_400_000).toISOString(),
  fare: { amountMinor: 41_500, currency: "SEK" }, fareLines: [], paymentStatus: "authorized", ratingStatus: "none", driver: null, stops: [],
  pickup: { address: "A", lat: 59.33, lng: 18.06 }, dropoff: { address: "B", lat: 59.34, lng: 18.07 }, ...over,
}) as unknown as Trip;

function server(trips: Trip[]) {
  const state = { trips, reads: 0, fail: false };
  const client = {
    baseUrl: "https://api.example.test",
    state: () => ({ accessToken: "a" }), admin: () => ({ adminId: "adm_1" }), subscribe: () => () => undefined,
    json: async (path: string) => {
      const [route, search] = path.split("?");
      const params = new URLSearchParams(search);
      if (route === "/admin/riders") return { items: [{ riderId: "rid_1", firstName: "Rider One", phone: "", status: "active", version: 1 }], nextCursor: null };
      if (route !== "/admin/trips" || params.get("kind") !== "scheduled") return { items: [], nextCursor: null };
      const from = Number(params.get("cursor") ?? 0);
      const statuses = params.getAll("status");
      // One full read = one first page that has the rides still without a driver.
      if (!from && (!statuses.length || statuses.includes("requested"))) state.reads += 1;
      if (state.fail) throw new Error("The server failed.");
      const rows = state.trips.filter((trip) => !statuses.length || statuses.includes(trip.status));
      const end = from + Number(params.get("limit"));
      return { items: rows.slice(from, end), nextCursor: end < rows.length ? String(end) : null };
    },
    post: async () => ({}), put: async () => ({}), del: async () => ({}),
  } as unknown as LiveClient;
  return { client, state };
}
const work = (rows: readonly DemoRecord[]) => rideCounts(scheduledRides(rows, [], NOW), NOW);

test("one booked ride without a driver, pickup in 30 minutes: the list has it and the Work card counts it, in red", async () => {
  const { client } = server([booked("trp_1")]);
  const rows = await createLiveAdminApi(client).list("reservations", null);
  assert.equal(rows.length, 1);
  assert.deepEqual({ upcoming: work(rows).upcoming, unassigned: work(rows).unassigned, assigned: work(rows).assigned }, { upcoming: 1, unassigned: 1, assigned: 0 });
  const ride = scheduledRides(rows, [], NOW)[0]!;
  assert.equal(ride.warning, "red");
  assert.deepEqual([ride.id, ride.rider, ride.category, ride.fareMinor, ride.estimated, ride.hasReturn], ["trp_1", "Rider One", "XL", 41_500, false, false]);
});

test("every booked ride of the server is in the list, also past its first 200; a ride asked for now is not", async () => {
  const { client } = server([...Array.from({ length: 250 }, (_, n) => booked(`trp_${n}`)), booked("trp_now", { kind: "now" })]);
  assert.equal((await createLiveAdminApi(client).list("reservations", null)).length, 250);
});

test("each server status is counted as the Reservations page's view of it", async () => {
  const driver = { driverId: "drv_1", firstName: "D" };
  const statuses = ["requested", "searching", "offered", "accepted", "driver_to_pickup", "arrived", "rider_onboard", "in_trip", "approaching_dropoff", "completed", "no_show", "expired", "failed", "cancelled_by_rider", "cancelled_by_driver", "cancelled_by_admin", "cancelled_by_system"];
  const none = new Set(["requested", "searching", "offered", "expired"]);
  const trips = statuses.map((status) => booked(`trp_${status}`, { status, ...(none.has(status) ? {} : { driver }) }));
  const rows = await createLiveAdminApi(server(trips).client).list("reservations", null);
  const wordOf: Record<string, View> = { waiting: "waiting", assigned: "assigned", no_show: "no_show", cancelled: "cancelled", failed: "failed" };
  assert.equal(rows.length, statuses.length);
  for (const trip of trips) {
    const row = rows.find((item) => item.id === trip.tripId)!;
    if (trip.status === "completed") assert.equal(row.status, "completed");
    else assert.ok(wordOf[row.status] && inView(trip, wordOf[row.status]!), `${trip.status} is ${row.status}`);
    assert.equal(row.driverId ?? null, trip.driver?.driverId ?? null, trip.status);
  }
  // A ride that failed is not one still to come.
  assert.equal(work(rows.filter((row) => row.status === "failed")).upcoming, 0);
});

test("polling: the list takes the page's read, and reads again when a held ride changed, when it is old, or after a failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { client, state } = server([booked("trp_1")]);
  const api = createLiveAdminApi(client);
  const path = reservationsPath(NO_FILTER);
  await readReservations(client, path);
  assert.equal(state.reads, 1);
  assert.equal((await api.list("reservations", null)).length, 1);
  t.mock.timers.tick(10_000);
  await Promise.all([api.list("reservations", null), api.list("reservations", null)]);
  assert.equal(state.reads, 1, "the Dashboard's clock makes no full read of its own");
  // The page itself always reads, and what it read is what the Dashboard shows next.
  state.trips = [booked("trp_1"), booked("trp_2")];
  await readReservations(client, path);
  assert.equal(state.reads, 2);
  assert.equal((await api.list("reservations", null)).length, 2);
  assert.equal(state.reads, 2);
  // The live stream says a held ride changed: read again at once.
  state.trips = [booked("trp_1", { status: "accepted", driver: { driverId: "drv_1" } }), booked("trp_2")];
  noteEventForReads({ type: "trip.changed", entityId: "trp_1" });
  assert.equal(work(await api.list("reservations", null)).assigned, 1);
  assert.equal(state.reads, 3);
  // 30 seconds old: read again.
  t.mock.timers.tick(30_000);
  state.fail = true;
  await assert.rejects(api.list("reservations", null));
  state.fail = false;
  assert.equal((await api.list("reservations", null)).length, 2, "a failed read is never kept");
  assert.equal(state.reads, 5);
});

test("another country is another read, never the kept one", async () => {
  const { client, state } = server([booked("trp_1")]);
  await readReservations(client, reservationsPath({ params: [["country", "SE"]], denied: false }));
  await createLiveAdminApi(client).list("reservations", null);
  assert.equal(state.reads, 2);
});
