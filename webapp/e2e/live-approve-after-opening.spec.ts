import { expect, test, type Page } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * Contract v0.18.297 (approve after opening): an approval counts only for a file this admin opened with
 * GET /admin/documents/{id}/file. The fake keeps the server's rule (movera-server src/documents/service.ts,
 * approveWhatWasOpened): the approved file was opened = approved, whichever was opened last; none opened = 409 not_opened;
 * only the other file of the paper opened = 409 version_mismatch.
 */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS", "access-control-expose-headers": "*" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

async function openingServer(page: Page, documents: { documentId: string; type: string; status: string; expiresAt?: string; renewalOf?: string }[], slow?: string) {
  const state = await fakeTripServer(page, { admin: { permissions: ["overview.read", "drivers.read", "drivers.activate", "documents.approve", "vehicles.edit", "trips.read", "zones.read"] } });
  const anna = state.drivers.find((item) => item.driverId === "D1001")!;
  anna.documents = [{ documentId: "DOC1", type: "terms", status: "approved" }, ...documents] as typeof anna.documents;
  const opened: string[] = [];
  const reviews: { id: string; status: number }[] = [];
  await page.route(/\/api\/v1\/admin\/documents\/(DOC2|REN2)\/(file|review)$/, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const [, , , , , id, what] = new URL(route.request().url()).pathname.split("/");
    if (what === "file") {
      if (id === slow) await new Promise((done) => setTimeout(done, 400));
      opened.push(id!);
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "image/png" }, body: PNG });
    }
    const reply = (status: number, body: unknown) => { reviews.push({ id: id!, status }); return route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) }); };
    if (opened.length === 0) return reply(409, { code: "conflict", message: "The server's own sentence.", requestId: "r-409o", retryable: false, reason: "not_opened" });
    if (!opened.includes(id!)) return reply(409, { code: "version_mismatch", message: "The server's own sentence.", requestId: "r-409v", retryable: false });
    return reply(200, { documentId: id, ownerId: "D1001", type: "driving_license", status: "approved", version: 3 });
  });
  return { opened, reviews };
}

const approve = async (page: Page) => {
  await expect(page.getByTestId("expires-at")).toHaveValue(""); // a reopened dialog starts empty
  await page.getByTestId("expires-at").fill("30/06/2031");
  await page.getByRole("button", { name: "Approve", exact: true }).last().click();
};

test("a paper opened in the page is approved; one not opened says to open the file first", async ({ page }) => {
  const server = await openingServer(page, [{ documentId: "DOC2", type: "driving_license", status: "in_review" }]);
  await signIn(page);
  await page.goto("/drivers/D1001?tab=documents");
  const row = page.locator('tr[data-document-type="driving_license"]');
  await row.getByRole("button", { name: "Approve", exact: true }).click();
  await approve(page);
  await expect(page.getByText("Open the file before you approve it.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).last().click();
  await row.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.locator("img.live-file")).toBeVisible();
  expect(server.opened).toEqual(["DOC2"]);
  await page.locator(".modal.open").getByRole("button", { name: "Approve", exact: true }).first().click();
  await approve(page);
  await expect.poll(() => server.reviews).toEqual([{ id: "DOC2", status: 409 }, { id: "DOC2", status: 200 }]);
});

test("compare: both files were seen, so the new one can be approved, also when the current file answers last", async ({ page }) => {
  const server = await openingServer(page, [
    { documentId: "DOC2", type: "driving_license", status: "approved", expiresAt: "2026-11-20T00:00:00Z" },
    { documentId: "REN2", type: "driving_license", status: "in_review", expiresAt: "2036-11-20T00:00:00Z", renewalOf: "DOC2" },
  ], "DOC2");
  await signIn(page);
  await page.goto("/drivers/D1001?tab=documents");
  await page.getByRole("button", { name: "Compare and review" }).click();
  const compare = page.getByTestId("renewal-compare");
  await expect(compare.locator('[data-side="current"] img')).toBeVisible();
  await expect(compare.locator('[data-side="new"] img')).toBeVisible();
  await page.getByRole("button", { name: "Approve the new one" }).click();
  await approve(page);
  await expect.poll(() => server.reviews).toEqual([{ id: "REN2", status: 200 }]);
});
