import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeSettings, fakeTripServer, signIn } from "./live-fake";

/**
 * v0.18.222 (contract.json#pickupLock; PICKUP-LOCK-A): Pricing › Fees "Set pickup circle: price kept, no new lookup
 * within X m" (PICKUP-CIRCLE-300, owner 2026-12-14; was "Pin move before booking: price never higher within X m"). The fake pricing server below behaves as the contract says for this key (adminRead, radius.useStandard,
 * keptKeys.pricing): GET serves pickupLock { meters, source } (own | standard | default), a PUT drops `source`, keeps a
 * stored value the document leaves out, and removes it when the request names it in removeKeys.
 */

const PRICING_ADMIN = { permissions: [...ADMIN.permissions, "settings.read", "settings.edit", "settings.publish"] };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });

type Settings = Awaited<ReturnType<typeof fakeSettings>>;
type PutBody = { zoneId?: string; country?: string; expectedVersion: number; document: Record<string, unknown>; removeKeys?: string[] };

/** A 0.18.222 server for the pricing document only; everything else goes on to fakeSettings. */
async function pickupLockServer(page: Page, settings: Settings, { served = true } = {}) {
  const puts: PutBody[] = [];
  const stored = (key: string) => (settings.docs.get(key)?.document["pickupLock"] as { meters: number } | undefined) ?? null;
  const serve = (key: string, doc: Record<string, unknown>) => {
    if (!served) {
      const { pickupLock: _old, ...rest } = doc;
      return rest;
    }
    const own = stored(key);
    const standard = key === "pricing:standard-SE" ? null : stored("pricing:standard-SE");
    const pickupLock = own ? { meters: own.meters, source: "own" } : standard ? { meters: standard.meters, source: "standard" } : { meters: 300, source: "default" };
    return { ...doc, pickupLock };
  };
  await page.route(`${API}/api/v1/admin/config/pricing**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS" || url.pathname.endsWith("/history") || url.pathname.endsWith("/use-standard")) return route.fallback();
    if (request.method() === "GET") {
      const key = `pricing:${url.searchParams.get("zoneId") ?? `standard-${url.searchParams.get("country")}`}`;
      const entry = settings.docs.get(key);
      if (!entry) return route.fallback();
      return json(route, 200, { doc: "pricing", ...entry, document: serve(key, entry.document), updatedAt: "2026-12-13T09:00:00Z" });
    }
    if (request.method() === "PUT") {
      const body = request.postDataJSON() as PutBody;
      puts.push(structuredClone(body));
      const key = `pricing:${body.zoneId ?? `standard-${body.country}`}`;
      const entry = settings.docs.get(key)!;
      if (body.expectedVersion !== entry.version) return json(route, 409, { code: "version_mismatch", message: "Changed.", requestId: "r-409", retryable: false });
      const next = { ...body.document };
      const lock = next["pickupLock"] as { meters: number; source?: string } | undefined;
      if (lock) next["pickupLock"] = { meters: lock.meters };
      else if (!body.removeKeys?.includes("pickupLock") && stored(key)) next["pickupLock"] = stored(key);
      settings.docs.set(key, { ...entry, version: entry.version + 1, document: next });
      return json(route, 200, { doc: "pricing", ...settings.docs.get(key), document: serve(key, next), updatedAt: "2026-12-13T10:00:00Z" });
    }
    return route.fallback();
  });
  return { puts };
}

async function open(page: Page, zone: string, opts: { served?: boolean; standardMeters?: number; zoneMeters?: number } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fakeTripServer(page, { admin: PRICING_ADMIN });
  const settings = await fakeSettings(page);
  if (opts.standardMeters !== undefined) {
    const e = settings.docs.get("pricing:standard-SE")!;
    settings.docs.set("pricing:standard-SE", { ...e, document: { ...e.document, pickupLock: { meters: opts.standardMeters } } });
  }
  if (opts.zoneMeters !== undefined) {
    const e = settings.docs.get(`pricing:${zone}`)!;
    settings.docs.set(`pricing:${zone}`, { ...e, document: { ...e.document, pickupLock: { meters: opts.zoneMeters } } });
  }
  const server = await pickupLockServer(page, settings, { served: opts.served ?? true });
  await signIn(page);
  await page.goto(`/pricing?scope=all,standard-SE&zone=${zone}&tab=fees`);
  await expect(page.getByTestId("fees-pickup-lock")).toBeVisible({ timeout: 20_000 });
  return { settings, server };
}

const confirm = async (page: Page) => {
  const modal = page.locator(".modal.open").last();
  const pick = modal.getByTestId("where-pick");
  if (await pick.count()) {
    const all = pick.locator('[data-command="admin.confirm.tickAll"]');
    if (await all.count()) await all.click();
    else await pick.getByRole("checkbox").first().check();
  }
  const reason = modal.getByLabel(/^(Reason|Skäl)$/);
  if ((await reason.count()) && (await reason.inputValue()) === "") await reason.selectOption({ index: 1 });
  await modal.getByRole("button", { name: /^(Confirm|Bekräfta)$/ }).click();
};

const field = (page: Page) => page.getByTestId("fees-pickup-lock").getByLabel("Set pickup circle: price kept, no new lookup within");

async function publish(page: Page) {
  await page.getByRole("region", { name: "Unpublished changes" }).getByRole("button", { name: "Publish changes" }).click();
  await confirm(page);
}

test("edit → publish → reload: the zone's own value is sent as { meters } only, never source, and comes back as own", async ({ page }) => {
  const { server } = await open(page, "Z002");
  const card = page.getByTestId("fees-pickup-lock");
  await expect(card).toHaveAttribute("data-source", "default");
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/pickup-lock-default-en.png` });
  await expect(field(page)).toHaveValue("300");
  await field(page).fill("150");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect(server.puts[0]!.document["pickupLock"]).toEqual({ meters: 150 });
  expect(server.puts[0]!.removeKeys).toBeUndefined();
  await page.reload();
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "own");
  await expect(field(page)).toHaveValue("150");
  await expect(page.getByTestId("pickup-lock-badge")).toHaveText("Own value");
  if (process.env.SHOTS) await page.getByTestId("fees-pickup-lock").screenshot({ path: `${process.env.SHOTS}/pickup-lock-zone-own-en.png` });
});

test("a zone following the country standard: shown with source standard; publishing another fee does not write pickupLock", async ({ page }) => {
  const { server } = await open(page, "Z002", { standardMeters: 500 });
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "standard");
  await expect(field(page)).toHaveValue("500");
  await expect(page.getByTestId("pickup-lock-badge")).toHaveText("Country standard");
  await expect(page.getByTestId("pickup-lock-use-standard")).toHaveCount(0);
  await page.getByLabel("Shortest trip").fill("200");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect(server.puts[0]!.document["minTripMeters"]).toBe(200);
  expect("pickupLock" in server.puts[0]!.document).toBe(false);
});

test("Use country standard: the zone document without pickupLock plus removeKeys [\"pickupLock\"]; the zone then follows its country", async ({ page }) => {
  const { server } = await open(page, "Z002", { standardMeters: 400, zoneMeters: 120 });
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "own");
  await expect(field(page)).toHaveValue("120");
  await page.getByTestId("pickup-lock-use-standard").click();
  await expect(page.getByTestId("pickup-lock-badge")).toHaveText("Follows the country standard after Publish");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect("pickupLock" in server.puts[0]!.document).toBe(false);
  expect(server.puts[0]!.removeKeys).toEqual(["pickupLock"]);
  await page.reload();
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "standard");
  await expect(field(page)).toHaveValue("400");
});

test("old server (no pickupLock served): read-only, 'Needs the server update (0.18.222)', and the key is never sent", async ({ page }) => {
  const { server } = await open(page, "Z002", { served: false });
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "not-served");
  await expect(page.getByTestId("pickup-lock-old-server")).toHaveText("Needs the server update (0.18.222)");
  await expect(field(page)).toBeDisabled();
  await page.getByLabel("Shortest trip").fill("200");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect("pickupLock" in server.puts[0]!.document).toBe(false);
  expect(server.puts[0]!.removeKeys).toBeUndefined();
});

test("validation: 1001 m is marked invalid and nothing is saved; the after-booking rule is linked", async ({ page }) => {
  const { server } = await open(page, "Z002");
  await field(page).fill("1001");
  await expect(field(page)).toHaveAttribute("aria-invalid", "true");
  await field(page).fill("300");
  await expect(page.getByTestId("pickup-lock-after-booking").getByRole("link")).toHaveAttribute("href", /\/dispatch\/rules\?tab=rides&zone=Z002&card=Pickup\+move\+after\+accept/);
  expect(server.puts).toEqual([]);
});

/**
 * Fable 2 M11 (was e2e/live-pickup-circle.spec.ts on the card branch), moved onto this screen (admin decision
 * 2026-12-15, option A): pickupLock is never sent for a "standard" or "default" zone unless its number is edited, is
 * re-sent as { meters } when it is the zone's own, and typing back the served value is no change.
 */
test("M11: a zone that follows the country shows its 150 m; an untouched publish sends no pickupLock and no removeKeys", async ({ page }) => {
  const { server } = await open(page, "Z002", { standardMeters: 150 });
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "standard");
  await expect(field(page)).toHaveValue("150");
  await page.getByLabel("Shortest trip").fill("100");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect("pickupLock" in server.puts[0]!.document).toBe(false);
  expect(server.puts[0]!.removeKeys).toBeUndefined();
});

test("M11: a zone on the built-in default (300): an untouched publish sends no pickupLock", async ({ page }) => {
  const { server } = await open(page, "Z002");
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "default");
  await page.getByLabel("Shortest trip").fill("100");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect("pickupLock" in server.puts[0]!.document).toBe(false);
  expect(server.puts[0]!.removeKeys).toBeUndefined();
});

test("M11: a zone with its own value, untouched: the publish re-sends the stored value as { meters } only", async ({ page }) => {
  const { server } = await open(page, "Z002", { standardMeters: 400, zoneMeters: 120 });
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "own");
  await page.getByLabel("Shortest trip").fill("100");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect(server.puts[0]!.document["pickupLock"]).toEqual({ meters: 120 });
  expect(server.puts[0]!.removeKeys).toBeUndefined();
});

test("M11: the circle round-trips on a zone that follows the country: 200 is sent as { meters } only and comes back as own", async ({ page }) => {
  const { server } = await open(page, "Z002", { standardMeters: 150 });
  await field(page).fill("200");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect(server.puts[0]!.document["pickupLock"]).toEqual({ meters: 200 });
  expect(server.puts[0]!.removeKeys).toBeUndefined();
  await page.reload();
  await expect(page.getByTestId("fees-pickup-lock")).toHaveAttribute("data-source", "own");
  await expect(field(page)).toHaveValue("200");
});

test("M11: Use country standard on a zone with its own 500 m sends no pickupLock and removeKeys [\"pickupLock\"]", async ({ page }) => {
  const { server } = await open(page, "Z002", { standardMeters: 0, zoneMeters: 500 });
  await expect(field(page)).toHaveValue("500");
  await page.getByTestId("pickup-lock-use-standard").click();
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect("pickupLock" in server.puts[0]!.document).toBe(false);
  expect(server.puts[0]!.removeKeys).toEqual(["pickupLock"]);
});

test("B: a zone that types its country's value back (400, then 150) sends no pickupLock: it keeps following the country", async ({ page }) => {
  const { server } = await open(page, "Z002", { standardMeters: 150 });
  await field(page).fill("400");
  await field(page).fill("150");
  await page.getByLabel("Shortest trip").fill("100");
  await publish(page);
  await expect.poll(() => server.puts.length).toBe(1);
  expect("pickupLock" in server.puts[0]!.document).toBe(false);
  expect(server.puts[0]!.removeKeys).toBeUndefined();
});

test("M11: the country Standard has the circle without Use country standard", async ({ page }) => {
  await open(page, "standard-SE");
  await expect(field(page)).toHaveValue("300");
  await expect(page.getByTestId("pickup-lock-use-standard")).toHaveCount(0);
});
