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
