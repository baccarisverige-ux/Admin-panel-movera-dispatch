import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { forgetMoneyKeys } from "./moneyKey.ts";
import {
  CLAIM_STATES, approveClaim, approveMaxMinor, claimOf, claimsOf, decideAllowed, photoPath, refuseClaim, waitingForStaff,
} from "./cleaningClaims.ts";
import { CLEANING_ASK_HOURS, DEFAULT_CLEANING_CLAIMS, cleaningClaimsIssue, cleaningClaimsOf, cleaningMaxMinor } from "../pricing/cleaningClaims.ts";

/** Contract 0.18.259 (contract.json#cleaningClaims; owner decisions 185-188): the admin half of the cleaning fee claim. */
const SEK = (amountMinor: number) => ({ amountMinor, currency: "SEK" });
const CLAIM = {
  claimId: "cc_1", tripId: "T1", state: "asked", amountAsked: SEK(80000), words: "Vomit on the back seat",
  photos: [{ photoId: "p1", url: "/api/v1/admin/cleaning-claims/cc_1/photos/p1", expiresAt: "2026-12-24T10:00:00Z" }],
  askedAt: "2026-12-23T10:00:00Z", maxAmount: SEK(200000), zoneId: "stockholm", driverId: "D1", driverFirstName: "Ali",
};

test("setting: defaults from the contract (off, charge off, 24 h); 1-72 hours; absent = defaults", () => {
  assert.deepEqual(DEFAULT_CLEANING_CLAIMS, { on: false, chargeOn: false, askWithinHours: 24 });
  assert.deepEqual(CLEANING_ASK_HOURS, { min: 1, max: 72 });
  assert.deepEqual(cleaningClaimsOf(undefined), DEFAULT_CLEANING_CLAIMS);
  assert.deepEqual(cleaningClaimsOf({ on: true, chargeOn: true, askWithinHours: 48 }), { on: true, chargeOn: true, askWithinHours: 48 });
  assert.deepEqual(cleaningClaimsOf({ on: "yes", askWithinHours: 99 }), DEFAULT_CLEANING_CLAIMS);
});

test("setting: on in a currency without a maximum (TND) is refused before any save; SEK and EUR have one", () => {
  assert.equal(cleaningMaxMinor("SEK"), 200000);
  assert.equal(cleaningMaxMinor("EUR"), 15000);
  assert.equal(cleaningMaxMinor("TND"), null);
  assert.match(cleaningClaimsIssue({ on: true, chargeOn: false, askWithinHours: 24 }, "TND") ?? "", /no maximum/);
  assert.equal(cleaningClaimsIssue({ on: false, chargeOn: false, askWithinHours: 24 }, "TND"), null);
  assert.equal(cleaningClaimsIssue({ on: true, chargeOn: true, askWithinHours: 24 }, "SEK"), null);
});

test("reads: list and one claim; unknown states and bad rows are dropped, never crash", () => {
  assert.deepEqual(CLAIM_STATES, ["asked", "approved", "refused", "paid", "disagreed", "no_answer", "upheld"]);
  const list = claimsOf({ items: [CLAIM, { claimId: 3 }, { ...CLAIM, claimId: "cc_2", state: "weird" }], nextCursor: "c2" });
  assert.equal(list.items.length, 1);
  assert.equal(list.nextCursor, "c2");
  assert.equal(claimOf(CLAIM)?.driverId, "D1");
  assert.equal(claimOf(null), null);
});

test("who decides: asked, disagreed and no_answer wait for staff; approve max = min(asked, maxAmount)", () => {
  for (const state of CLAIM_STATES) assert.equal(decideAllowed(state), ["asked", "disagreed", "no_answer"].includes(state), state);
  assert.deepEqual(waitingForStaff, ["asked", "disagreed", "no_answer"]);
  assert.equal(approveMaxMinor(claimOf(CLAIM)!), 80000);
  assert.equal(approveMaxMinor(claimOf({ ...CLAIM, amountAsked: SEK(300000) })!), 200000);
  assert.equal(approveMaxMinor(claimOf({ ...CLAIM, maxAmount: undefined })!), 80000);
});

test("photo: the url's own path, read with the admin's sign-in (no /api/v1 twice)", () => {
  assert.equal(photoPath(CLAIM.photos[0]!), "/admin/cleaning-claims/cc_1/photos/p1");
  assert.equal(photoPath({ photoId: "p 2", url: "" }, "cc_1"), "/admin/cleaning-claims/cc_1/photos/p%202");
});

type Sent = { path: string; body: unknown; key?: string };
const client = (answers: Array<() => unknown>) => {
  const sent: Sent[] = [];
  return { sent, post: async <T,>(path: string, body?: unknown, key?: string) => { sent.push({ path, body, key }); return answers.shift()!() as T; } };
};

test("approve: amountMinor and a trimmed note; one key per claim until a definite answer (moneyPost)", async () => {
  forgetMoneyKeys();
  const c = client([() => { throw new ApiError(0, "lost", { retryable: true }); }, () => ({ ...CLAIM, state: "approved", amountApproved: SEK(50000) })]);
  await assert.rejects(approveClaim(c, "cc_1", 50000, "  ok  "));
  const done = await approveClaim(c, "cc_1", 50000, "  ok  ");
  assert.equal(done?.state, "approved");
  assert.deepEqual(c.sent[0]!.body, { amountMinor: 50000, note: "ok" });
  assert.equal(c.sent[0]!.path, "/admin/cleaning-claims/cc_1/approve");
  assert.equal(c.sent[1]!.key, c.sent[0]!.key);
});

test("approve without a note sends no note; refuse needs a note (1-500) and sends nothing without one", async () => {
  forgetMoneyKeys();
  const c = client([() => CLAIM, () => ({ ...CLAIM, state: "refused" })]);
  await approveClaim(c, "cc_9", 100, "   ");
  assert.deepEqual(c.sent[0]!.body, { amountMinor: 100 });
  await assert.rejects(refuseClaim(c, "cc_1", "   "), /note/i);
  assert.equal(c.sent.length, 1);
  await refuseClaim(c, "cc_1", " Photos show nothing ");
  assert.deepEqual(c.sent[1], { path: "/admin/cleaning-claims/cc_1/refuse", body: { note: "Photos show nothing" }, key: c.sent[1]!.key });
});

test("publish: once any part of fees.cleaningClaims is written, the whole object goes; untouched, nothing is added", async () => {
  const { wholeCleaningClaims } = await import("./liveSettings.ts");
  const built = { fees: { cleaningClaims: { on: true, chargeOn: false, askWithinHours: 48 } } };
  const half = { fees: { cleaningFee: 1, cleaningClaims: { on: true, askWithinHours: 48 } } };
  wholeCleaningClaims(half, built);
  assert.deepEqual(half.fees.cleaningClaims, { on: true, chargeOn: false, askWithinHours: 48 });
  const untouched: { fees: Record<string, unknown> } = { fees: { cleaningFee: 1 } };
  wholeCleaningClaims(untouched, built);
  assert.equal("cleaningClaims" in untouched.fees, false);
});

// ---- L's CRITICAL note on dce454b5: the card charge waits for the server's payout. The switch stays locked and off.
test("'Customers may pay an approved claim in the app' is locked (read-only, off) until the server's payout is OK", async () => {
  const { readFileSync } = await import("node:fs");
  const ui = readFileSync(new URL("../pricing/FeesPanel.tsx", import.meta.url), "utf8");
  const line = ui.split("\n").find((l) => l.includes('aria-label={tr("Customers may pay an approved claim in the app")}'))!;
  assert.match(line, /checked=\{false\}/);
  assert.match(line, /disabled(?=[ />])(?!=)/);
  assert.doesNotMatch(line, /onChange=/);
  assert.match(ui, /data-testid="cleaning-charge-locked"/);
});

// ---- Owner decision 312: a company member's paid cleaning fee goes to the COMPANY. No admin text promises the driver gets it himself.
test("decision 312: no cleaning fee text says the driver gets the money; it says the company for a company member", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const texts = [read("../pricing/FeesPanel.tsx"), read("../pages/CleaningClaimsPage.tsx"), read("../ui/settingInfo/pricing.ts").split("pricing.cleaningClaims")[1] ?? ""];
  for (const text of texts) assert.doesNotMatch(text, /the driver gets (all of it|500 kr)/);
  assert.match(texts[0]!, /or to the company for a company member/);
  assert.match(texts[1]!, /or to the company for a company member/);
});

// ---- Q94 (Rules ANSWERS:578): until the cleaning_fee step is there, support does not pay a cleaning fee by hand to a company member.
test("Q94: the cleaning fee page's help says not to pay a company member's cleaning fee by hand yet", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../pages/CleaningClaimsPage.tsx", import.meta.url), "utf8");
  assert.match(page, /tr\("Do not pay a cleaning fee by hand to a company member: the step for it is not there yet\."\)/);
});
