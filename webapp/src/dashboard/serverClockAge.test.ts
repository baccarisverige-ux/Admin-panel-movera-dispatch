import assert from "node:assert/strict";
import test from "node:test";
import { liveDrivers, seenText } from "./live.ts";
import { createListReaders } from "../live/listReaders.ts";
import { presenceRecord } from "../live/liveAdminApi.ts";
import { setLiveData } from "../live/realData.ts";
import { resetServerClock } from "../live/serverClock.ts";
import type { LiveClient } from "../live/session.ts";
import type { Driver, LiveDriverList, LiveDriverRow, Rider } from "../live/types.ts";

/**
 * LOC-7 (rider-location PLAN.md, admin part): the live card's "last GPS N min ago" is the age by the SERVER's clock
 * (LiveDriverList.serverTime minus the driver's last fix), never by the admin's own computer clock. A computer two
 * hours fast must not call a driver heard three minutes ago "last GPS 123 min ago".
 */
test("LOC-7: last GPS age by the server's clock from GET /admin/live/drivers, not the computer's", async () => {
  const realNow = Date.now;
  const computer = Date.parse("2026-12-24T12:00:00Z");
  const server = computer - 2 * 3_600_000; // this computer's clock is two hours fast
  Date.now = () => computer;
  setLiveData(true);
  try {
    const row: LiveDriverRow = {
      driverId: "D7", firstName: "Lo", onlineStatus: "online", location: { lat: 59.33, lng: 18.06, accuracy: 6, measuredAt: new Date(server - 180_000).toISOString() },
      lastFixAt: new Date(server - 180_000).toISOString(), stale: true, zoneId: "Z001",
    } as LiveDriverRow;
    const answer: LiveDriverList = { items: [row], staleAfterSeconds: 120, serverTime: new Date(server).toISOString() };
    const client = { json: async () => answer } as unknown as LiveClient;
    const presence = new Map<string, LiveDriverRow>();
    await createListReaders(client, new Map<string, Driver>(), new Map<string, Rider>(), presence).readPresence();
    const [driver] = liveDrivers([presenceRecord(presence.get("D7")!)], [], [], [], 0);
    assert.equal(driver!.lastSeenMin, 3);
    assert.equal(seenText(driver!), " · last GPS 3 min ago");
  } finally {
    Date.now = realNow;
    resetServerClock();
    setLiveData(false);
  }
});

test("LOC-7: without a server answer (or with a broken serverTime) the age is the computer's, as before", async () => {
  const realNow = Date.now;
  const computer = Date.parse("2026-12-24T12:00:00Z");
  Date.now = () => computer;
  setLiveData(true);
  try {
    const { noteServerTime } = await import("../live/serverClock.ts");
    noteServerTime("not a time");
    const row = { driverId: "D8", firstName: "Lo", onlineStatus: "online", location: { lat: 59.33, lng: 18.06, accuracy: 6, measuredAt: new Date(computer - 120_000).toISOString() }, lastFixAt: new Date(computer - 120_000).toISOString(), stale: true, zoneId: "Z001" } as LiveDriverRow;
    const [driver] = liveDrivers([presenceRecord(row)], [], [], [], 0);
    assert.equal(driver!.lastSeenMin, 2);
  } finally {
    Date.now = realNow;
    resetServerClock();
    setLiveData(false);
  }
});
