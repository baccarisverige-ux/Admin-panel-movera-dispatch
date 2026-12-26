import { test } from "node:test";
import assert from "node:assert/strict";
import { createLiveAdminApi, INCIDENT_BY_ID_LIST, INCIDENTS_OF_TRIP_LIST, OPEN_INCIDENTS_LIST } from "./liveAdminApi.ts";
import { resetLists } from "./liveLists.ts";
import type { LiveClient } from "./session.ts";
import { marketZoneIds } from "../markets/markets.ts";

/**
 * A case read by its own id (the SOS alarm's "Open the case", /incidents/:id) is the server's answer: the country and
 * zones picked in the top bar never cut it. The server already keeps to the admin's own zones. Every list stays cut.
 */
const ZONE_A = marketZoneIds("SE")[0]!;
const ZONE_B = marketZoneIds("FR")[0]!;
const incident = (incidentId: string, zoneId: string, status = "open") => ({ incidentId, tripId: "T1", kind: "sos", severity: "critical", status, zoneId, openedAt: "2026-12-25T10:00:00Z" });
const rows = [incident("inc_a", ZONE_A), incident("inc_b", ZONE_B), incident("inc_a_old", ZONE_A, "resolved"), incident("inc_b_old", ZONE_B, "resolved")];

/** The lists answer every zone, whatever is asked, so the panel's own check of the rows is what is tested. */
function api() {
  resetLists();
  const reads: string[] = [];
  const client = {
    baseUrl: "https://api.example.test",
    state: () => ({ accessToken: "a" }),
    admin: () => ({ adminId: "adm_1", role: "super", scope: { zones: "all" } }),
    subscribe: () => () => undefined,
    json: async (path: string) => {
      reads.push(path);
      const [route, search] = path.split("?");
      const one = /^\/admin\/incidents\/([^/]+)$/.exec(route ?? "");
      if (one) return rows.find((row) => row.incidentId === one[1]) ?? null;
      if (route !== "/admin/incidents") return { items: [], nextCursor: null };
      const statuses = new URLSearchParams(search ?? "").getAll("status");
      return { items: rows.filter((row) => !statuses.length || statuses.includes(row.status)), nextCursor: null };
    },
    post: async () => ({}),
    put: async () => ({}),
    del: async () => ({}),
  } as unknown as LiveClient;
  return { api: createLiveAdminApi(client), reads };
}
const ids = (list: readonly { id: string }[]) => list.map((row) => row.id);

test("a case read by id is shown when the top bar has another zone picked", async () => {
  const { api: admin, reads } = api();
  const found = await admin.list(`${INCIDENT_BY_ID_LIST}inc_b`, ZONE_A);
  assert.deepEqual(ids(found), ["inc_b"]);
  assert.equal(found[0]!.zoneId, ZONE_B, "the case keeps its own zone");
  assert.deepEqual(reads, ["/admin/incidents/inc_b"]);
});

test("a case read by id is shown when the top bar has another whole country picked, or a zone it cannot open", async () => {
  const { api: admin } = api();
  assert.deepEqual(ids(await admin.list(`${INCIDENT_BY_ID_LIST}inc_b`, marketZoneIds("SE"))), ["inc_b"]);
  assert.deepEqual(ids(await admin.list(`${INCIDENT_BY_ID_LIST}inc_b`, ["__scope-denied__"])), ["inc_b"]);
});

test("a case the server does not have stays not found", async () => {
  const { api: admin } = api();
  assert.deepEqual(await admin.list(`${INCIDENT_BY_ID_LIST}inc_nope`, ZONE_A), []);
  assert.deepEqual(await admin.list(INCIDENT_BY_ID_LIST, ZONE_A), []);
});

test("the open list, the history and a trip's cases still leave the other zone out", async () => {
  const { api: admin } = api();
  assert.deepEqual(ids(await admin.list(OPEN_INCIDENTS_LIST, ZONE_A)), ["inc_a"]);
  assert.deepEqual(ids(await admin.list("incidents", ZONE_A)), ["inc_a", "inc_a_old"]);
  assert.deepEqual(ids(await admin.list(`${INCIDENTS_OF_TRIP_LIST}T1`, ZONE_A)), ["inc_a", "inc_a_old"]);
  assert.deepEqual(await admin.list(OPEN_INCIDENTS_LIST, ["__scope-denied__"]), []);
  resetLists();
});
