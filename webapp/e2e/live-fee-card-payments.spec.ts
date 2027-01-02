import { expect, test, type Page } from "@playwright/test";
import { moneyAdmin, refusal, serve, type Answer } from "./live-money-fake";

/**
 * The rider's wallet › Card payments of fees (contract stripeFees): what the card paid, what was paid twice, and the
 * Refund button: which fee it names, the reason it sends, and that one press is one refund.
 */
const sek = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const at = { createdAt: "2027-06-10T08:00:00Z" };
const PAYMENTS = [
  { tripId: "T2001", paymentIntentId: "pi_1", amount: sek(6_000), status: "succeeded", ...at, paidAt: "2027-06-10T08:01:00Z" },
  { tripId: "T2001", paymentIntentId: "pi_2", amount: sek(6_000), status: "succeeded", ...at, paidTwice: true, overpaid: sek(4_550) },
  { tripId: "T2003", paymentIntentId: "pi_3", amount: sek(12_050), status: "succeeded", ...at, amountMismatch: true },
  { tripId: "T2002", paymentIntentId: "pi_4", amount: sek(9_900), status: "refunded", ...at },
  { tripId: "T2002", paymentIntentId: "pi_5", amount: sek(9_900), status: "failed", ...at },
];
const box = (page: Page) => page.getByTestId("live-stripe-fee-payments");
const line = (page: Page, nth: number) => page.getByTestId("stripe-fee-payment").nth(nth);

async function open(page: Page, rights: string[], refund: (nth: number) => Answer | Promise<Answer>, paid: () => unknown[] = () => PAYMENTS) {
  await moneyAdmin(page, rights);
  await serve(page, "/admin/riders/R501/fee-payments", () => ({ body: { items: paid() } }));
  const sent = await serve(page, "/admin/riders/R501/fees/T2001/stripe-refund", (_call, nth) => refund(nth));
  await page.goto("/riders/R501?tab=wallet");
  await expect(box(page)).toBeVisible();
  return sent;
}

test("every payment with its amount and state; paid twice says how much to refund; one Refund per fee", async ({ page }) => {
  const sent = await open(page, ["finance.read", "finance.edit"], () => ({ body: {} }));
  await expect(page.getByTestId("stripe-fee-payment")).toHaveText([
    /^T2001 · 60,00\skr · Paid$/,
    /^T2001 · 60,00\skr · Paid · Paid twice\s*Refund$/,
    /^T2003 · 120,50\skr · Paid · Amount differs: check in Stripe\.\s*Refund$/,
    /^T2002 · 99,00\skr · Refunded$/,
    /^T2002 · 99,00\skr · Failed$/,
  ]);
  await expect(page.getByTestId("stripe-paid-twice").getByRole("listitem")).toHaveText(["T2001 · Paid twice: refund 45,50 kr."]);
  // The button of a fee paid twice names the part paid too much, not the whole payment.
  await expect(line(page, 1).getByRole("button", { name: "Refund" })).toHaveAttribute("title", /^45,50\skr$/);
  await expect(line(page, 2).getByRole("button", { name: "Refund" })).toHaveAttribute("title", /^120,50\skr$/);
  await expect(line(page, 1).getByRole("button", { name: "Refund" })).toBeDisabled();
  await box(page).getByLabel("Reason").fill("   ");
  await expect(line(page, 1).getByRole("button", { name: "Refund" })).toBeDisabled();
  expect(sent).toEqual([]);
});

test("Refund sends the reason once, also on two presses in the same instant, and the list shows the new state", async ({ page }) => {
  let done = false;
  let answerNow = () => {};
  const held = new Promise<void>((resolve) => { answerNow = resolve; });
  const sent = await open(page, ["finance.read", "finance.edit"], async () => {
    await held;
    done = true;
    return { body: { ok: true } };
  }, () => (done ? PAYMENTS.map((p) => (p.paymentIntentId === "pi_2" ? { ...p, status: "refund_pending", paidTwice: false } : p)) : PAYMENTS));
  await box(page).getByLabel("Reason").fill(" Paid twice by mistake ");
  // Two presses in the same instant, before the page can switch the button off.
  await line(page, 1).getByRole("button", { name: "Refund" }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(line(page, 2).getByRole("button", { name: "Refund" })).toBeDisabled();
  answerNow();
  await expect(box(page).getByRole("status")).toHaveText("Refund sent. The money goes back to the card.");
  await expect(line(page, 1)).toContainText("Refund pending");
  await expect(page.getByTestId("stripe-paid-twice")).toHaveCount(0);
  await expect(box(page).getByLabel("Reason")).toHaveValue("");
  expect(sent).toEqual([{ method: "POST", path: "/admin/riders/R501/fees/T2001/stripe-refund", query: "", key: expect.stringMatching(/.{8,}/), body: { reason: "Paid twice by mistake", approvalAware: true } }]);
});

test("over the limit the refund waits for a second admin: the page never says the money was sent", async ({ page }) => {
  await open(page, ["finance.read", "finance.edit"], () => ({ status: 202, body: { status: "pending_approval", approvalId: "AP1" } }));
  await box(page).getByLabel("Reason").fill("Paid twice by mistake");
  await line(page, 1).getByRole("button", { name: "Refund" }).click();
  await expect(box(page).getByRole("status")).toHaveText("Over the limit: waiting for a second admin.");
  await expect(box(page)).not.toContainText("Refund sent");
});

test("the only admin approves with the own code: the same refund goes again with it", async ({ page }) => {
  const sent = await open(page, ["finance.read", "finance.edit"], (nth) => (nth === 1 ? refusal(403, "forbidden", "second_factor_required") : { body: { ok: true } }));
  await serve(page, "/admin/payments/second-approval", () => ({ body: { on: true, maxMinor: { SEK: 1_000 }, defaults: { on: true, maxMinor: { SEK: 200_000 } } } }));
  await serve(page, "/admin/auth/totp", () => ({ body: { enrolled: true, recoveryCodesLeft: 8, required: false } }));
  await page.reload();
  await box(page).getByLabel("Reason").fill("Paid twice by mistake");
  await expect(page.getByTestId("self-approve")).toHaveCount(0);
  await line(page, 1).getByRole("button", { name: "Refund" }).click();
  const own = line(page, 1).getByTestId("self-approve");
  await own.getByLabel("Your two-step code (only admin)").fill("12345");
  await expect(own.getByRole("button", { name: "Approve it myself" })).toBeDisabled();
  await own.getByLabel("Your two-step code (only admin)").fill("123456");
  await own.getByRole("button", { name: "Approve it myself" }).click();
  await expect(own.getByRole("status")).toHaveText("Refund sent. The money goes back to the card.");
  expect(sent.map((call) => call.body)).toEqual([
    { reason: "Paid twice by mistake", approvalAware: true },
    { reason: "Paid twice by mistake", approvalAware: true, secondFactor: { totpCode: "123456" } },
  ]);
  // The refusal was an answer: the next request is a new one (under the old key the server would repeat its refusal).
  expect(sent[1]!.key).not.toBe(sent[0]!.key);
});

test("the own code without a reason approves nothing: the code box closes when the reason is taken out", async ({ page }) => {
  const sent = await open(page, ["finance.read", "finance.edit"], () => refusal(403, "forbidden", "second_factor_required"));
  await serve(page, "/admin/payments/second-approval", () => ({ body: { on: true, maxMinor: { SEK: 1_000 }, defaults: { on: true, maxMinor: { SEK: 200_000 } } } }));
  await serve(page, "/admin/auth/totp", () => ({ body: { enrolled: true, recoveryCodesLeft: 8, required: false } }));
  await page.reload();
  await box(page).getByLabel("Reason").fill("Paid twice by mistake");
  await line(page, 1).getByRole("button", { name: "Refund" }).click();
  await expect(line(page, 1).getByRole("button", { name: "Approve it myself" })).toBeVisible();
  await box(page).getByLabel("Reason").fill("  ");
  await expect(page.getByRole("button", { name: "Approve it myself" })).toHaveCount(0);
  await expect(page.getByLabel("Your two-step code (only admin)")).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test("without finance.edit the payments are shown and there is no Refund", async ({ page }) => {
  await open(page, ["finance.read"], () => ({ body: {} }));
  await expect(page.getByTestId("stripe-fee-payment")).toHaveCount(5);
  await expect(box(page).getByRole("button")).toHaveCount(0);
  await expect(box(page).getByLabel("Reason")).toHaveCount(0);
});

test("a refund the server refuses: the page says why, and nothing looks refunded", async ({ page }) => {
  await open(page, ["finance.read", "finance.edit"], () => refusal(403, "forbidden"));
  await box(page).getByLabel("Reason").fill("Paid twice by mistake");
  await line(page, 1).getByRole("button", { name: "Refund" }).click();
  await expect(box(page).getByRole("status")).toHaveText("Your role cannot do that.");
  await expect(box(page).getByLabel("Reason")).toHaveValue("Paid twice by mistake");
  await expect(line(page, 1)).toContainText("Paid twice");
});
