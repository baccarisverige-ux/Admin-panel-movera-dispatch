import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../api/httpClient.ts";
import type { CommandInput } from "../api/create.ts";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import { forgetMoneyKeys, heldMoneyRequests } from "./moneyKey.ts";
import { reservationRecord, tripRecord } from "./recordMappers.ts";
import { remember } from "./realData.ts";
import type { LiveClient } from "./session.ts";
import type { Trip } from "./types.ts";

/**
 * DEEP-ADMIN-CANCEL-ON-CHANGED-RIDE: a step on a ride is for the ride its dialog showed. When the ride is another one by
 * now (status, driver, payment, amounts) nothing is sent and the admin is told with the existing text. The system's own
 * steps that no one sees as a change (an offer sent or run out while it searches, near the drop-off) stop nobody.
 */
const CHANGED = /Someone changed this since you opened it\. The page shows the newest version; make your change again\./;
const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
type Row = Record<string, unknown>;
const ride = (more: Row = {}): Row => ({ tripId: "trp_1", version: 5, kind: "live", status: "arrived", riderId: "rid_1", driverId: "drv_1", driver: { driverId: "drv_1", firstName: "Erik" }, zoneId: "Z002", categoryId: "economy", paymentMethod: "cash", fare: sek(20_000), driverEarnings: sek(16_000), driverTotal: sek(16_000), createdAt: "2026-12-31T09:00:00Z", updatedAt: "2026-12-31T09:05:00Z", pickup: { lat: 59, lng: 18, address: "A" }, dropoff: { lat: 59, lng: 18, address: "B" }, ...more });
type Step = { action: string; path: string; more?: Row; booked?: true; change?: Row; patch?: Row; value?: unknown };
const searching = { status: "searching", driverId: null, driver: null, driverTotal: undefined, driverEarnings: undefined };
const requested = { ...searching, status: "requested", kind: "scheduled" };
const accepted = { status: "accepted", kind: "scheduled" };
/** A finished, paid ride: 200.00, of which `refunded` is given back. */
const paid = (refunded: number): Row => ({ status: "completed", paymentStatus: refunded ? "partially_refunded" : "captured", moneySplit: { riderPaid: sek(20_000), driverTotal: sek(16_000), movera: sek(4_000), refunded: sek(refunded) } });
const STEPS: Step[] = [
  { action: "admin.trip.cancel", path: "/cancel", patch: { cancelReasonCode: "admin_other" } },
  { action: "admin.trip.reassign", path: "/reassign" },
  { action: "admin.trip.noShow", path: "/no-show" },
  { action: "admin.trip.complete", path: "/complete", more: { status: "in_trip" }, change: { status: "completed" } },
  { action: "admin.trip.adjust", path: "/adjust", patch: { driverPayMinor: 18_000 } },
  { action: "admin.trip.waiting", path: "/adjust", patch: { waitingMin: 4 } },
  { action: "admin.reservation.dispatchNow", path: "/reservation/dispatch-now", booked: true, more: requested },
  { action: "admin.reservation.unassign", path: "/reservation/unassign", booked: true, more: accepted },
  { action: "admin.reservation.assign", path: "/assign", booked: true, more: requested, value: { driverId: "drv_9" } },
  { action: "admin.reservation.cancel", path: "/cancel", booked: true, more: accepted },
  { action: "admin.reservation.offer", path: "/radar-group", booked: true, more: requested, value: { driverId: "drv_9" } },
  { action: "admin.reservation.raise", path: "/driver-bonus", booked: true, more: requested, value: { amountMinor: 2_000 } },
  { action: "admin.reservation.noShow", path: "/no-show", booked: true, more: accepted },
  // FABLE APPS, point 3: the other tools of the trip page that act on the ride the admin saw.
  { action: "admin.trip.driverBonus", path: "/driver-bonus", more: searching, value: { amountMinor: 2_000, bonusScope: "both" } },
  { action: "admin.trip.assign", path: "/assign", more: searching, value: { driverId: "drv_9" } },
  { action: "admin.trip.radarGroup", path: "/radar-group", more: searching, value: { driverIds: ["drv_9"] } },
  { action: "admin.trip.pinUnlock", path: "/pin/unlock", more: { pinBlocked: true, pinAttempts: 9 } },
  { action: "admin.trip.refund", path: "/refund", more: paid(0), patch: { reasonCode: "goodwill" } },
];
/** The ways the ride is another one than the dialog showed. */
const CHANGES: [string, Row][] = [
  ["status", { status: "rider_onboard" }],
  ["driver", { driverId: "drv_2", driver: { driverId: "drv_2", firstName: "Anna" } }],
  ["payment method", { paymentMethod: "card" }],
  ["price", { fare: sek(25_000) }],
  ["driver's pay", { driverTotal: sek(19_000) }],
  ["money added for the driver", { driverBonus: sek(3_000) }],
  ["amount paid", { moneySplit: { ...(paid(0)["moneySplit"] as Row), riderPaid: sek(15_000) } }],
  ["amount given back", { moneySplit: paid(5_000)["moneySplit"] }],
];
type Post = { path: string; body: Row; key?: string | undefined };
/** A server with one ride. `answer` may refuse or lose a write. */
function world(row: Row, answer: (post: Post, n: number) => unknown = () => ({ ...row, version: Number(row["version"]) + 1 })) {
  forgetMoneyKeys();
  const posts: Post[] = [];
  const now = { ride: row };
  const post = async (path: string, body: Row, key?: string) => { posts.push({ path, body, key }); return answer(posts.at(-1)!, posts.length); };
  const client = {
    baseUrl: "https://api.example.test", state: () => ({ accessToken: "a" }), admin: () => ({ adminId: "adm_1" }), subscribe: () => () => undefined,
    put: async () => ({}), del: async () => ({}), post,
    json: async (path: string, init?: { method?: string; body?: string; idempotencyKey?: string }) => (init?.method === "POST" ? post(path, JSON.parse(init.body ?? "{}") as Row, init.idempotencyKey) : structuredClone(now.ride)),
  } as unknown as LiveClient;
  return { api: createLiveAdminApi(client), posts, now };
}
/** What the page hands over at the press: the record it showed, as the pages do. */
function press(step: Step, shown: Row): CommandInput {
  const record = (step.booked ? reservationRecord : tripRecord)(shown as unknown as Trip);
  remember([record]);
  return { action: step.action, targetId: "trp_1", reason: "Because", before: record.status, after: "x", entityState: record.status, patch: step.patch, value: step.value, shown: (record.liveTrip as { shown?: unknown } | undefined)?.shown } as unknown as CommandInput;
}
const conflict = () => new ApiError(409, "Stale version", { code: "version_mismatch", retryable: false });

for (const step of STEPS) {
  const shown = ride(step.more);
  test(`${step.action}: the ride is as shown: sent once`, async () => {
    const { api, posts } = world({ ...shown, version: 8 });
    await api.command(press(step, shown));
    assert.equal(posts.length, 1);
    assert.ok(posts[0]!.path.endsWith(step.path), posts[0]!.path);
    assert.equal(posts[0]!.body["expectedVersion"], 8);
  });
  test(`${step.action}: the ride is another one by now: nothing is sent`, async () => {
    for (const [what, change] of CHANGES) {
      if (what === "driver's pay" && !shown["driverId"]) continue; // the server names a driver's pay only with a driver
      if (what.startsWith("amount ") && !shown["moneySplit"]) continue; // and what was paid only after a paid end
      const { api, posts } = world({ ...shown, version: 8, ...change });
      await assert.rejects(api.command(press(step, shown)), CHANGED, what);
      assert.equal(posts.length, 0, what);
    }
  });
  test(`${step.action}: it changes in the last moment (409): the existing text`, async () => {
    const { api, posts } = world(shown, () => { throw conflict(); });
    await assert.rejects(api.command(press(step, shown)), (error: unknown) => error instanceof ApiError && error.status === 409 && CHANGED.test(error.message));
    assert.equal(posts.length, 1);
  });
}

test("D5: the dialog showed a searching ride, the rider is in the car: nothing is cancelled, also from a page that names only the status", async () => {
  const { api, posts } = world(ride({ status: "in_trip", version: 8 }));
  await assert.rejects(api.command({ action: "admin.trip.cancel", targetId: "trp_1", reason: "No driver found", entityState: "searching", before: "searching", after: "cancelled_by_admin", patch: { cancelReasonCode: "admin_other" } } as unknown as CommandInput), CHANGED);
  assert.equal(posts.length, 0);
});

test("the system's own steps are no change: an offer sent or run out while it searches, near the drop-off, a driver's position", async () => {
  const cancel = STEPS[0]!;
  for (const [was, is] of [
    [searching, { ...searching, status: "offered" }], [{ ...searching, status: "offered" }, searching],
    [{ status: "in_trip" }, { status: "approaching_dropoff" }],
    [{}, { driverLocation: { lat: 59.1, lng: 18.1, measuredAt: "2026-12-31T09:06:00Z" }, eta: { etaSeconds: 60, distanceMeters: 400, at: "2026-12-31T09:06:00Z" }, waiting: { paidMinutes: 2, chargedSecondsNow: 90 }, updatedAt: "2026-12-31T09:06:00Z" }],
  ] as [Row, Row][]) {
    const { api, posts } = world(ride({ ...is, version: 9 }));
    await api.command(press(cancel, ride(was)));
    assert.equal(posts.length, 1, JSON.stringify(is));
  }
});

test("a logged contact is a note, not a step on the ride: it is kept also when the ride changed", async () => {
  const shown = ride(accepted);
  const { api, posts } = world({ ...shown, version: 8, status: "driver_to_pickup" });
  await api.command(press({ action: "admin.reservation.contact", path: "", booked: true }, shown));
  assert.equal(posts.length, 1);
});

/** An offer leaves the ride searching for the eye, so the two presses are told apart only when they are at the same moment. */
const AT_ONCE = ["admin.trip.assign", "admin.trip.radarGroup", "admin.trip.pinUnlock"];
test("two admins send an offer or unlock the PIN in the same second: one is done, the other is told", async () => {
  for (const step of STEPS.filter((item) => AT_ONCE.includes(item.action))) {
    const shown = ride(step.more);
    const server = world(shown, (post) => {
      if (post.body["expectedVersion"] !== server.now.ride["version"]) throw conflict();
      return (server.now.ride = { ...shown, version: 6 });
    });
    const [a, b] = await Promise.allSettled([server.api.command(press(step, shown)), server.api.command(press(step, shown))]);
    assert.equal(a!.status, "fulfilled", step.action);
    assert.ok(b!.status === "rejected" && CHANGED.test((b.reason as Error).message), step.action);
  }
});

test("two admins do the same step at the same moment: one is done, the other is told", async () => {
  for (const step of STEPS.filter((item) => item.action !== "admin.trip.waiting" && !AT_ONCE.includes(item.action))) {
    const shown = ride(step.more);
    const server = world(shown, (post) => {
      if (post.body["expectedVersion"] !== server.now.ride["version"]) throw conflict();
      const added = step.action === "admin.trip.refund" ? paid(20_000) : ["admin.reservation.raise", "admin.trip.driverBonus"].includes(step.action) ? { driverBonus: sek(2_000) } : step.action === "admin.trip.adjust" ? { driverTotal: sek(18_000) } : { status: "cancelled_by_admin" };
      server.now.ride = { ...shown, ...added, version: 6 };
      return server.now.ride;
    });
    const [a, b] = [press(step, shown), press(step, shown)];
    await server.api.command(a);
    await assert.rejects(server.api.command(b), CHANGED, step.action);
    assert.equal(server.posts.length, 1, step.action);
  }
});

test("a money step without an answer keeps its one key: the next press sends the same request, or asks, and never a second one", async () => {
  for (const step of STEPS.filter((item) => ["admin.trip.adjust", "admin.trip.waiting", "admin.reservation.raise", "admin.trip.driverBonus", "admin.trip.refund"].includes(item.action))) {
    const shown = ride(step.more);
    const lost = (landed: boolean) => {
      const server = world(shown, (_post, n) => {
        if (landed && n === 1) server.now.ride = { ...shown, version: 6, driverTotal: sek(18_000), driverBonus: sek(2_000), ...(step.action === "admin.trip.refund" ? paid(20_000) : {}) };
        if (n === 1) throw new ApiError(0, "No answer", { code: "conflict", retryable: true });
        return { ...server.now.ride, version: 7 };
      });
      return server;
    };
    for (const landed of [false, true]) {
      const { api, posts } = lost(landed);
      const input = press(step, shown);
      await assert.rejects(api.command(input));
      // The first request is open: its own rule decides (the same bytes and key again), not the comparison.
      await api.command(input);
      assert.equal(posts.length, 2, `${step.action} ${landed}`);
      assert.ok(posts[0]!.key);
      assert.equal(posts[1]!.key, posts[0]!.key);
      assert.deepEqual(posts[1]!.body, posts[0]!.body);
      assert.deepEqual(heldMoneyRequests(), []);
    }
  }
});

/** A no-show whose fee is not paid; the server's own rules for it (movera-server src/admin/trips.ts:444 and :550-556). */
function endedRide(feeStatus: "owed" | "paid" = "owed") {
  const shown = ride({ status: "no_show", cancellation: { actor: "driver", reasonCode: "no_show", fee: sek(7_000), feeStatus, driverShare: sek(4_500) } });
  let moved = 0;
  let now: Row = shown;
  const server = world(shown, ({ path, body }) => {
    const end = now["cancellation"] as Row;
    if (path.endsWith("/reverse-no-show") && end["reversal"]) return now;
    if (body["expectedVersion"] !== now["version"]) throw conflict();
    if (path.endsWith("/adjust") && end["feeStatus"] !== "owed") throw new ApiError(409, "There is no unpaid fee on this trip.", { code: "conflict", reason: "no_fee_to_waive", retryable: false });
    if (end["feeStatus"] !== "waived") moved += 1;
    const reversal = path.endsWith("/reverse-no-show") ? { reversal: { at: "2026-12-31T10:00:00Z", by: "adm_1", reason: body["reason"], driverShareTakenBack: body["takeBackDriverShare"] === true } } : {};
    return (now = server.now.ride = { ...now, version: Number(now["version"]) + 1, cancellation: { ...end, feeStatus: "waived", ...reversal } });
  });
  const step = (name: "waiveFee" | "reverseNoShow", reason: string, takeBackDriverShare = false) => server.api.command({ action: `admin.trip.${name}`, targetId: "trp_1", reason, before: "no_show", after: "x", value: { takeBackDriverShare } } as unknown as CommandInput);
  return { ...server, step, moved: () => moved, saved: () => now, /** The second admin read the ride just before the first one's step was done. */ readBefore: () => { server.now.ride = shown; } };
}

test("ended ride, two admins, the second on his older page: waive or reverse again is not sent, he is told, the first one stays", async () => {
  for (const [name, told] of [["waiveFee", /already waived/], ["reverseNoShow", /already reversed/]] as const) {
    const { step, posts, now, moved } = endedRide();
    await step(name, "first");
    const after = structuredClone(now.ride);
    assert.match((await step(name, "second", true)).message, told);
    assert.deepEqual([posts.length, moved(), now.ride], [1, 1, after], name);
  }
});

test("ended ride, two admins in the same second: the fee moves once and the first one's record stays", async () => {
  for (const name of ["waiveFee", "reverseNoShow"] as const) {
    const { step, posts, saved, moved, readBefore } = endedRide();
    await step(name, "first");
    readBefore();
    // The server refuses the second waive; the second reverse gets the first one's answer.
    if (name === "waiveFee") await assert.rejects(step(name, "second"), (error: unknown) => error instanceof ApiError && error.status === 409);
    else assert.match((await step(name, "second")).message, /No-show reversed/);
    assert.deepEqual([posts.length, moved(), saved()["version"]], [2, 1, 6], name);
    if (name === "reverseNoShow") assert.equal(((saved()["cancellation"] as Row)["reversal"] as Row)["reason"], "first");
  }
});

test("ended ride, one waives and the other reverses: the fee moves once; a fee the rider paid meanwhile is not waived", async () => {
  for (const order of [["waiveFee", "reverseNoShow"], ["reverseNoShow", "waiveFee"]] as const) {
    const { step, moved } = endedRide();
    for (const name of order) await step(name, "Because");
    assert.equal(moved(), 1, order.join());
  }
  const { step, moved } = endedRide("paid");
  await assert.rejects(step("waiveFee", "Because"), /no unpaid fee/);
  assert.equal(moved(), 0);
});
