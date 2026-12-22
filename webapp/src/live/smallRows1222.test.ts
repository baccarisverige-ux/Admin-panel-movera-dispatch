import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { longRideRefusalText } from "../dispatch/longRide.ts";
import { fr } from "../i18n/fr.ts";
import { registerDictionary, setLanguage, tr, translate } from "../i18n/core.ts";
import { sv } from "../i18n/sv.ts";
import type { ConfigHttp } from "./configDocs.ts";
import { all } from "./listPages.ts";
import { createLiveSettings } from "./liveSettings.ts";
import type { LiveClient } from "./session.ts";

/** The small admin rows of the ledger, 2026-12-22 (Rules repo, plan/RULE0-LEDGER.md). */
registerDictionary("sv", sv);
registerDictionary("fr", fr);
afterEach(() => setLanguage("en"));
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// Admin train 7: the tab words of this row clash with B2 on main (#494, ANSWERS-B 13:45: "Open alerts" = "Alertes
// ouvertes" = "Öppna larm", "My alerts" = "Mes alertes" = "Mina larm"); that part is left out, main's words stay.
test("L-ADMIN-FRENCH-WORDS: the Alerts tabs keep the words of B2 (main); the Open button stays Ouvrir", () => {
  assert.match(read("../pages/AlertsPage.tsx"), /id: "open", get label\(\) \{ return tr\("Open alerts"\)/);
  assert.match(read("../alerts/OpenView.tsx"), /id: "mine", label: tr\("My alerts"\)/);
  setLanguage("fr");
  assert.deepEqual([tr("Open alerts"), tr("My alerts"), tr("Open"), tr("Mine")], ["Alertes ouvertes", "Mes alertes", "Ouvrir", "Les miens"]);
  setLanguage("sv");
  assert.deepEqual([tr("Open alerts"), tr("My alerts")], ["Öppna larm", "Mina larm"]);
  setLanguage("en");
});

test("L-ADMIN-FRENCH-WORDS: no French text has a normal space before a colon", () => {
  const shown = Object.keys(fr).map((key) => translate("fr", key));
  assert.deepEqual(shown.filter((text) => text.includes(" :")), []);
  assert.ok(shown.filter((text) => text.includes("\u00a0:")).length > 900, "the colons are still there");
  assert.equal(translate("fr", "Fixed category: {0}", ["a : b"]), "Catégorie fixe\u00a0: a : b", "a name or a note is never changed");
  const own = readdirSync(new URL("../support/autoMessages/", import.meta.url)).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  for (const name of own) assert.doesNotMatch(read(`../support/autoMessages/${name}`), /: "[^"]*\S : \{message\}/, name);
});

test("L-SMALL-WORDS: a number box of seconds shows its s in Swedish too; the plural ending stays empty", () => {
  assert.match(read("../dispatch/fields.tsx"), /unit=\{unit === "s" \? "s" : trx\(unit\)\}/);
  assert.match(read("../pages/RiskPage.tsx"), /item\.unit === "s" \? "s" : trx\(item\.unit\)/);
  setLanguage("sv");
  assert.equal(tr("s"), "");
});

const REFUSALS = [
  ["Long ride: only a Super admin can change these settings. Nothing was saved.", "Lång resa: bara en Super admin"],
  ["Long ride: On needs the country's VAT rule for the invoice line Long ride (Settings › Invoices). Nothing was saved.", "Lång resa: På behöver landets momsregel"],
  ["Long ride: before On in France, choose the categories that are never asked, or choose none. Nothing was saved.", "Lång resa: innan På i Frankrike"],
  ["Long ride: one of the categories that are never asked does not exist. Nothing was saved.", "Lång resa: en av kategorierna"],
  ["The question for a much longer ride is switched on per zone, not in a country's standard.", "Lång resa: "],
] as const;
test("L-LONG-RIDE-ENGLISH: a late refusal of the server is said in the admin's language", async () => {
  setLanguage("sv");
  for (const [english, swedish] of REFUSALS) {
    const refusal = Object.assign(new Error(english), { status: 403, reason: "super_admin_only" });
    const row = { version: 3, liveVersion: 1, usesStandard: false, document: { zoneId: "Z001" } };
    const http = { json: async () => structuredClone(row), put: async () => { throw refusal; }, post: async () => { throw refusal; } } as unknown as ConfigHttp;
    await assert.rejects(Promise.resolve(createLiveSettings(http, () => "2026-12-22T10:00:00Z").command("admin.config.publishAppDraft", { targetId: "Z001" })), (error: Error) => error.message.startsWith(swedish), english);
  }
  assert.equal(longRideRefusalText(new Error("Something else.")), null);
});

test("L-ADMIN-200-DRIVERS: Create payout offers every driver, not the first 200", async () => {
  const drivers = Array.from({ length: 450 }, (_, index) => ({ driverId: `D${index}` }));
  const client = {
    json: async (path: string) => {
      const query = new URL(`http://x${path}`).searchParams;
      const from = Number(query.get("cursor") ?? 0);
      const to = from + Number(query.get("limit"));
      return { items: drivers.slice(from, to), nextCursor: to < drivers.length ? String(to) : null };
    },
  } as unknown as LiveClient;
  assert.equal((await all(client, "/admin/drivers")).length, 450);
  const page = read("./LivePayouts.tsx");
  // Main already reads every page with readAllPages (M2b, allPages.test.ts); the page uses that form.
  assert.match(page, /queryKey: \["live", "payout-drivers"\], queryFn: \(\) => readAllPages<Driver>\(client, "\/admin\/drivers\?limit=200"\)/);
  assert.match(page, /drivers\.error \? <ErrorLine/, "a list that could not be read says so");
});
