import { expect, test, type Route } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/**
 * contract.json#chat.window, v0.18.231: a finished trip leaves Admin › Chat; its chat is read on the trip page. The
 * server refuses support's messages too when no driver is on the trip (409 chat_closed), so the trip page shows the
 * messages, one true line and no answer box.
 */

const SUPPORT = [...ADMIN.permissions, "support.reply"];
const HEADERS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "content-type": "application/json" };

type Message = { messageId: string; tripId: string; from: string; text: string; at: string };

test("trip page chat: a finished trip shows its messages, says the chat is closed and has no answer box", async ({ page }) => {
  await fakeTripServer(page, { admin: { permissions: SUPPORT } });
  // The fake trip T2001 (live-fake.ts) is completed, driver Anna.
  const messages: Message[] = [{ messageId: "msg1", tripId: "T2001", from: "rider", text: "Tack för resan!", at: "2026-10-25T08:30:00Z" }];
  const posts: { tripId: string; body: unknown; key?: string }[] = [];
  await page.route(`${API}/api/v1/trips/*/messages*`, async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: HEADERS });
    const tripId = decodeURIComponent(new URL(request.url()).pathname.split("/")[4]);
    if (request.method() === "POST") {
      const body = request.postDataJSON() as { text: string };
      posts.push({ tripId, body, key: request.headers()["idempotency-key"] });
      const message = { messageId: `msg${messages.length + 1}`, tripId, from: "support", text: body.text, at: "2026-10-26T09:21:00Z" };
      messages.push(message);
      return route.fulfill({ status: 201, headers: HEADERS, body: JSON.stringify(message) });
    }
    return route.fulfill({ status: 200, headers: HEADERS, body: JSON.stringify({ items: messages.filter((item) => item.tripId === tripId), nextCursor: null }) });
  });
  await signIn(page);
  await page.goto("/trips/T2001");
  const chat = page.getByTestId("trip-chat");
  await chat.getByRole("button", { name: "Show messages" }).click();
  await expect(chat.getByTestId("trip-chat-messages")).toContainText("Tack för resan!");
  await expect(chat).toContainText("This ride's chat is closed. Answer in the support conversation.");
  await expect(chat).not.toContainText("Support can still answer");
  await expect(chat.getByLabel("Message as Support")).toHaveCount(0);
  await expect(chat.getByRole("button", { name: "Send" })).toHaveCount(0);
  expect(posts).toEqual([]);
});
