import assert from "node:assert/strict";
import test from "node:test";
import { readAllPages } from "./allPages.ts";

// Order M2b (row L-ADMIN-200-DRIVERS): the driver choices of Create payout and Give to a driver follow nextCursor.
function server(total: number, perPage = 200) {
  const asked: string[] = [];
  const client = {
    json: async <T,>(path: string): Promise<T> => {
      asked.push(path);
      const start = Number(new URLSearchParams(path.split("?")[1]).get("cursor") ?? 0);
      const items = Array.from({ length: Math.max(0, Math.min(perPage, total - start)) }, (_, i) => ({ driverId: `D${start + i + 1}` }));
      return { items, nextCursor: start + perPage < total ? String(start + perPage) : null } as T;
    },
  };
  return { client, asked };
}

test("201 drivers: two pages, driver 201 is there, the cursor is sent", async () => {
  const { client, asked } = server(201);
  const all = await readAllPages<{ driverId: string }>(client as never, "/admin/drivers?accountStatus=active&limit=200");
  assert.equal(all.items.length, 201);
  assert.equal(all.items.at(-1)!.driverId, "D201");
  assert.equal(all.nextCursor, null);
  assert.equal(asked.length, 2);
  assert.match(asked[1]!, /[?&]cursor=200(&|$)/);
  assert.match(asked[1]!, /accountStatus=active/);
});

test("one page when the server says there is no more", async () => {
  const { client, asked } = server(3);
  assert.equal((await readAllPages(client as never, "/admin/drivers?limit=200")).items.length, 3);
  assert.equal(asked.length, 1);
});

test("a cursor that never ends stops after 20 pages", async () => {
  const client = { json: async <T,>(): Promise<T> => ({ items: [{ driverId: "x" }], nextCursor: "again" }) as T };
  assert.equal((await readAllPages(client as never, "/admin/drivers?limit=200")).items.length, 20);
});

// Row L-LISTS-4000 (Fable L, reading #501): after 20 pages (4,000 drivers) the list stops; it must say so, once,
// under the list, in Create payout and Reservations; a list read to its end says nothing.
test("L-LISTS-4000: 20 full pages and more behind them: cut, with the number shown", async () => {
  const { client, asked } = server(4001);
  const all = await readAllPages<{ driverId: string }>(client as never, "/admin/drivers?limit=200");
  assert.equal(all.items.length, 4000);
  assert.equal(all.cut, true);
  assert.equal(asked.length, 20);
});

test("L-LISTS-4000: a list read to its end is not cut, also at exactly 4,000", async () => {
  assert.equal((await readAllPages(server(4000).client as never, "/admin/drivers?limit=200")).cut, false);
  assert.equal((await readAllPages(server(3).client as never, "/admin/drivers?limit=200")).cut, false);
});

test("L-LISTS-4000: the sentence in en / sv / fr, and both lists show it under the list", async () => {
  const { tr, setLanguage, registerDictionary } = await import("../i18n/core.ts");
  const { sv } = await import("../i18n/sv.ts");
  const { fr } = await import("../i18n/fr.ts");
  const { LIST_CUT_WORDS } = await import("./allPages.ts");
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("en");
    assert.equal(tr(LIST_CUT_WORDS, ["4000"]), "Only the first 4000 drivers are listed.");
    setLanguage("sv");
    assert.equal(tr(LIST_CUT_WORDS, ["4000"]), "Bara de första 4000 förarna visas.");
    setLanguage("fr");
    assert.equal(tr(LIST_CUT_WORDS, ["4000"]), "Seuls les 4000 premiers chauffeurs sont affichés.");
  } finally {
    setLanguage("en");
  }
  const { readFileSync } = await import("node:fs");
  for (const file of ["./LivePayouts.tsx", "./LiveReservations.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /drivers\.data\?\.cut \? <(p|span) className="op-help" data-testid="drivers-list-cut">\{tr\(LIST_CUT_WORDS, \[String\(drivers\.data\.items\.length\)\]\)\}<\/\1> : null/, file);
  }
});
