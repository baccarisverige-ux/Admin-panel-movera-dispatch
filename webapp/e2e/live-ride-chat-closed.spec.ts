import { expect, test, type Page, type Route } from "@playwright/test";
import { ADMIN, API, fakeTripServer, signIn } from "./live-fake";

/**
 * contract.json#chat.window, v0.18.231: the ride chat is open only while a driver is on the ride; after it the server
 * refuses support too (409 invalid_transition, reason chat_closed). Admin › Chat then shows no answer box and one true
 * line, and the open chat stays the open one: what was typed never lands in another ride's chat.
 */
const CLOSED = "This ride's chat is closed. Answer in the support conversation.";
const HEADERS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "content-type": "application/json" };
const chat = (tripId: string, riderFirstName: string, status = "in_trip") => ({ tripId, zoneId: "Z001", status, riderFirstName, driverFirstName: "Anna", messageCount: 1, lastMessageAt: "2026-10-26T09:13:00Z", lastFrom: "rider" });

async function open(page: Page, rows: ReturnType<typeof chat>[]) {
  const server = { rows, closed: [] as string[], posts: [] as string[] };
  await fakeTripServer(page, { admin: { permissions: [...ADMIN.permissions, "support.reply"] } });
  await page.route(`${API}/api/v1/admin/chats*`, (route: Route) => route.fulfill({ status: 200, headers: HEADERS, body: JSON.stringify({ items: server.rows, nextCursor: null }) }));
  await page.route(`${API}/api/v1/trips/*/messages*`, async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: HEADERS });
    const tripId = decodeURIComponent(new URL(request.url()).pathname.split("/")[4]!);
    if (request.method() !== "POST") return route.fulfill({ status: 200, headers: HEADERS, body: JSON.stringify({ items: [{ messageId: `m-${tripId}`, tripId, from: "rider", text: `Hello from ${tripId}`, at: "2026-10-26T09:13:00Z" }], nextCursor: null }) });
    server.posts.push(tripId);
    if (server.closed.includes(tripId)) return route.fulfill({ status: 409, headers: HEADERS, body: JSON.stringify({ code: "invalid_transition", reason: "chat_closed", message: "You can write while a driver is on the trip; the chat closes at drop-off.", requestId: "r-409", retryable: false }) });
    return route.fulfill({ status: 201, headers: HEADERS, body: JSON.stringify({ messageId: "m2", tripId, from: "support", text: "x", at: "2026-10-26T09:14:00Z" }) });
  });
  await signIn(page);
  await page.goto("/chat");
  return { server, thread: page.getByTestId("live-chat-thread") };
}

test("Chat: a ride that has ended shows the true line and no answer box", async ({ page }) => {
  const { thread } = await open(page, [chat("T2001", "Omar", "completed")]);
  await expect(thread).toContainText("Hello from T2001");
  await expect(thread).toContainText(CLOSED);
  await expect(thread.getByLabel("Message as Support")).toHaveCount(0);
  await expect(thread.getByRole("button", { name: "Send" })).toHaveCount(0);
  await expect(thread).not.toContainText("Support can still answer");
});

test("Chat: when the server refuses because the ride has just ended, the box goes away and the chat stays", async ({ page }) => {
  const { server, thread } = await open(page, [chat("T2002", "Omar"), chat("T2009", "Lea")]);
  await expect(thread.getByRole("heading")).toHaveText("Omar – Anna");
  await thread.getByLabel("Message as Support").fill("Hi Omar");
  // The ride ends: the server refuses, and the ride leaves the list of open chats.
  server.closed.push("T2002");
  server.rows = server.rows.slice(1);
  await thread.getByRole("button", { name: "Send" }).click();
  await expect(thread).toContainText(CLOSED);
  await expect(thread.getByRole("heading")).toHaveText("Omar – Anna");
  await expect(thread.getByLabel("Message as Support")).toHaveCount(0);
  expect(server.posts).toEqual(["T2002"]);
});

test("Chat: an open ride still has the answer box, and another chat starts with an empty one", async ({ page }) => {
  const { server, thread } = await open(page, [chat("T2002", "Omar"), chat("T2009", "Lea")]);
  await expect(thread).not.toContainText(CLOSED);
  await thread.getByLabel("Message as Support").fill("Only for Omar");
  await page.getByTestId("live-chat-trips").getByRole("button", { name: /Lea/ }).click();
  await expect(thread.getByRole("heading")).toHaveText("Lea – Anna");
  await expect(thread.getByLabel("Message as Support")).toHaveValue("");
  await thread.getByLabel("Message as Support").fill("Hi Lea");
  await thread.getByRole("button", { name: "Send" }).click();
  await expect(thread.getByLabel("Message as Support")).toHaveValue("");
  expect(server.posts).toEqual(["T2009"]);
});
