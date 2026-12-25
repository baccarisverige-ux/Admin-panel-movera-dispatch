import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { ALERTS_KEY, emptyAlertBook } from "../alerts/engine.ts";
import { rememberCountry } from "../markets/countryMemory.ts";
import { INCIDENT_OPS_KEY, emptyIncidentOps } from "../safety/cases.ts";
import { createLiveAdminApi } from "./liveAdminApi.ts";
import type { LiveClient } from "./session.ts";

/**
 * The incident and alert settings are kept per country: they are read and saved for the country the top bar shows
 * (markets/countryMemory.ts scopeFor, the top bar's own function), also when the address names no country.
 */
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) } });
const address = (search: string) => Object.assign(globalThis, { location: { search } });
beforeEach(() => { store.clear(); address(""); });

type Admin = { adminId: string; role: string; permissions: string[]; scope: { zones: "all" | string[]; countries?: string[] } };
const ADMIN: Admin = { adminId: "adm_1", role: "super", permissions: [], scope: { zones: "all" } };
function setup(admin: Admin | null = ADMIN) {
  const calls: { method: string; path: string; country: string | null; settings?: unknown }[] = [];
  const client = {
    baseUrl: "https://api.example.test", state: () => ({ accessToken: "a" }), admin: () => admin, subscribe: () => () => undefined,
    json: async (path: string, init: { method?: string; body?: string } = {}) => {
      const [route = "", search] = path.split("?");
      const body = init.body ? (JSON.parse(init.body) as { country?: string; settings?: unknown }) : {};
      calls.push({ method: init.method ?? "GET", path: route, country: new URLSearchParams(search).get("country") ?? body.country ?? null, ...(body.settings ? { settings: body.settings } : {}) });
      return { rev: 1, settings: {}, rules: [], records: [], mutes: {}, quiet: { on: false, from: "22:00", to: "07:00" }, people: [] };
    },
    post: async () => ({}), put: async () => ({}), del: async () => ({}),
  } as unknown as LiveClient;
  const api = createLiveAdminApi(client);
  const incident = { action: "admin.incident.settings", targetId: "incident settings", reason: "", before: "", after: "", value: { ...emptyIncidentOps(), draftRev: 2 } };
  const me = { on: true, from: "22:00", to: "07:00" };
  const book = { ...emptyAlertBook(), draftRev: 2, personal: { adm_1: { quiet: me } } };
  const alert = (action: string) => ({ action, targetId: "few_drivers", reason: "", before: "", after: "", value: book });
  return { api, calls, incident, alert };
}
const ALERT_SAVES = ["admin.alerts.settings", "admin.alerts.rule", "admin.alerts.quiet", "admin.alerts.mute"];

test("the last country used, none in the address: settings are read and saved for that country", async () => {
  rememberCountry("adm_1", "TN");
  const { api, calls, incident, alert } = setup();
  await api.readSlice(INCIDENT_OPS_KEY, emptyIncidentOps());
  await api.readSlice(ALERTS_KEY, emptyAlertBook());
  await api.command(incident);
  for (const action of ALERT_SAVES) await api.command(alert(action));
  assert.deepEqual(calls.map((call) => call.country), Array(7).fill("TN"));
});

test("the address wins: its country, and the country of its zones", async () => {
  rememberCountry("adm_1", "TN");
  const { api, calls } = setup();
  address("?country=FR");
  await api.readSlice(INCIDENT_OPS_KEY, emptyIncidentOps());
  store.clear();
  address("?scope=FR-PC");
  await api.readSlice(ALERTS_KEY, emptyAlertBook());
  assert.deepEqual(calls.map((call) => call.country), ["FR", "FR"]);
});

test("a remembered country the admin may not open is never used", async () => {
  rememberCountry("adm_1", "TN");
  const { api, calls } = setup({ ...ADMIN, scope: { zones: "all", countries: ["FR"] } });
  await api.readSlice(INCIDENT_OPS_KEY, emptyIncidentOps());
  assert.deepEqual(calls.map((call) => call.country), ["FR"]);
});

test("no country known (signed out, or a zone the admin may not open): nothing is read or saved, with a plain error", async () => {
  const swedish: Admin = { ...ADMIN, scope: { zones: "all", countries: ["SE"] } };
  for (const { admin, search } of [{ admin: null, search: "" }, { admin: swedish, search: "?scope=FR-PC" }]) {
    address(search);
    const { api, calls, incident, alert } = setup(admin);
    const plain = /This is not possible right now\. Reload the page to see what is true now\./;
    await assert.rejects(api.readSlice(INCIDENT_OPS_KEY, emptyIncidentOps()), plain);
    await assert.rejects(api.readSlice(ALERTS_KEY, emptyAlertBook()), plain);
    await assert.rejects(api.command(incident), plain);
    for (const action of ALERT_SAVES) await assert.rejects(api.command(alert(action)), plain);
    assert.deepEqual(calls, []);
  }
});

test("a country whose settings were not read yet is never saved over", async () => {
  address("?country=SE");
  const { api, calls, incident, alert } = setup();
  await api.readSlice(INCIDENT_OPS_KEY, emptyIncidentOps());
  await api.readSlice(ALERTS_KEY, emptyAlertBook());
  address("?country=FR");
  await assert.rejects(api.command(incident));
  await assert.rejects(api.command(alert("admin.alerts.settings")));
  assert.deepEqual(calls.filter((call) => call.method !== "GET"), []);
});

test("a saved book names its country, so no other country's page shows it", async () => {
  address("?country=FR");
  const { api, incident, alert } = setup();
  await api.readSlice(INCIDENT_OPS_KEY, emptyIncidentOps());
  await api.readSlice(ALERTS_KEY, emptyAlertBook());
  assert.equal((await api.command(incident)).slice?.country, "FR");
  assert.equal((await api.command(alert("admin.alerts.settings"))).slice?.country, "FR");
});
