import type { Locator, Page } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/**
 * For the specs of the money screens (live-owing-drivers, live-card-limits, live-fee-card-payments,
 * live-bonus-campaign-money, live-driver-income-year): one faked endpoint at a time on top of fakeTripServer, every
 * call kept exactly as the page sent it, and a page clock that stands still, so no test depends on today's date.
 */
export type Sent = { method: string; path: string; query: string; key: string | undefined; body: unknown };
export type Answer = { status?: number; body: unknown } | { text: string; type: string };

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };

/** Answers every call whose path (after /api/v1) is `path` and keeps it; the answer may change from call to call. */
export async function serve(page: Page, path: string, answer: (call: Sent, nth: number) => Answer | Promise<Answer>): Promise<Sent[]> {
  const calls: Sent[] = [];
  await page.route((url) => url.origin === API && url.pathname === `/api/v1${path}`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const call: Sent = { method: request.method(), path: url.pathname.replace("/api/v1", ""), query: url.search.slice(1), key: request.headers()["idempotency-key"], body: request.postData() ? request.postDataJSON() : null };
    calls.push(call);
    const made = await answer(call, calls.length);
    if ("text" in made) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": made.type }, body: made.text });
    return route.fulfill({ status: made.status ?? 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(made.body) });
  });
  return calls;
}

/** The server's refusal, in the contract's error shape. */
export const refusal = (status: number, code: string, reason?: string, projection?: unknown): Answer => ({ status, body: { code, message: "The server's own English text", requestId: "r-1", retryable: false, ...(reason ? { reason } : {}), ...(projection ? { projection } : {}) } });

/** Signed in, in English, with exactly these rights, on 15 June 2027, 12:00 in Stockholm. */
export async function moneyAdmin(page: Page, rights: string[]): Promise<void> {
  await page.clock.setFixedTime(new Date("2027-06-15T10:00:00Z"));
  await fakeTripServer(page, { admin: { language: "en", permissions: [...ADMIN.permissions.filter((right) => right !== "finance.read"), ...rights] } });
  await signIn(page);
}

/** Presses a button twice in the same instant, before the page can switch it off. */
export const pressTwice = (button: Locator): Promise<void> => button.evaluate((element: HTMLButtonElement) => { element.click(); element.click(); });
