/**
 * v0.18.188 (contract.json#deletionFollowUp; owner 2026-11-29 "safe way" + "add a section in admin for drivers' and
 * riders' deleted account history"; area c77): People › Deleted accounts (query, status words, kept counts, no name
 * after the erase, CSV name) and the Support mark of the server-only account_deletion ticket with its age.
 * Rule 36: fails on main (no src/live/deletedAccounts.ts, contract copy 0.18.184).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CONTRACT_VERSION } from "../domain/contract.ts";
import { MENU } from "../nav.ts";
import { DELETION_CATEGORY, deletedCsvName, deletedName, deletedQuery, deletedStatusText, isDeletionTicket, keptText, openSinceText, readDeletedAccounts, startedByText, type DeletedAccount } from "./deletedAccounts.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

const C = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8"));
const OPENAPI = readFileSync(new URL("../../../contracts/openapi.yaml", import.meta.url), "utf8");
const SUPPORT = readFileSync(new URL("./LiveSupport.tsx", import.meta.url), "utf8");
/** The open ticket's own marks are under the three dots of the chat window; the topic names have their own file. */
const CHAT_MENU = readFileSync(new URL("../support/chatDock/ChatMenu.tsx", import.meta.url), "utf8");
const TOPICS = readFileSync(new URL("./ticketTopics.tsx", import.meta.url), "utf8");
const row = (extra: Partial<DeletedAccount> = {}): DeletedAccount => ({ accountKind: "driver", accountId: "drv_1", requestedAt: "2026-11-29T10:00:00Z", startedBy: "person", status: "closed", eraseDueAt: "2026-12-29T10:00:00Z", daysLeft: 20, firstName: "Ali", ticketId: "tkt_1", kept: { trips: 3, earningsEntries: 2, walletEntries: 0, debts: 1 }, ...extra });

test("the admin carries contract 0.18.188 with the deleted-accounts routes; the category is server-only", () => {
  assert.equal(CONTRACT_VERSION, C.version);
  assert.equal(C.deletionFollowUp.category, DELETION_CATEGORY);
  assert.ok(!C.support.categories.includes(DELETION_CATEGORY));
  assert.match(OPENAPI, /operationId: adminDeletedAccounts\n/);
  assert.match(OPENAPI, /operationId: adminDeletedAccountsCsv\n/);
});

test("the query leaves empty filters out; the read keeps only real rows", async () => {
  assert.equal(deletedQuery({ kind: "rider" }), "kind=rider");
  assert.equal(deletedQuery({ kind: "driver", from: "2026-11-01", to: "2026-11-30", country: "SE", zoneId: "Z001" }, "c1"), "kind=driver&from=2026-11-01&to=2026-11-30&country=SE&zoneId=Z001&cursor=c1");
  const paths: string[] = [];
  const page = await readDeletedAccounts({ json: async <T,>(p: string) => { paths.push(p); return { items: [row(), { accountId: 5 }], nextCursor: "n" } as T; } }, { kind: "driver" });
  assert.deepEqual(paths, ["/admin/deleted-accounts?kind=driver"]);
  assert.equal(page.items.length, 1);
  assert.equal(page.nextCursor, "n");
});

test("status, started by, kept counts; no name after the erase", () => {
  const d = (iso: string) => iso.slice(0, 10);
  assert.equal(deletedStatusText(row(), d), "Closed, pending erase (20 days left)");
  assert.equal(deletedStatusText(row({ status: "erased", erasedAt: "2026-12-29T11:00:00Z" }), d), "Personal data erased on 2026-12-29");
  assert.equal(startedByText(row()), "The driver in the app");
  assert.equal(startedByText(row({ accountKind: "rider" })), "The rider in the app");
  assert.equal(keptText(row()), "Trips: 3 · Earnings: 2 · Debts: 1");
  assert.equal(keptText(row({ accountKind: "rider", kept: { trips: 1, earningsEntries: 0, walletEntries: 4, debts: 0 } })), "Trips: 1 · Wallet: 4 · Debts: 0");
  assert.equal(deletedName(row()), "Ali · drv_1");
  assert.equal(deletedName(row({ status: "erased", firstName: "Ali" })), "drv_1");
  assert.equal(deletedCsvName("rider", "2026-11-29"), "movera-deleted-riders-2026-11-29.csv");
});

test("Support marks the account_deletion ticket with its open-since age; not an app topic", () => {
  assert.ok(isDeletionTicket("account_deletion") && !isDeletionTicket("account"));
  const now = new Date("2026-12-02T12:00:00Z");
  assert.equal(openSinceText("2026-11-29T10:00:00Z", now), "Open 3 days");
  assert.equal(openSinceText("2026-12-02T07:00:00Z", now), "Open 5 h");
  assert.match(SUPPORT, /isDeletionTicket\(item\.category\) \? <DeletionMark/);
  assert.match(CHAT_MENU, /isDeletionTicket\(ticket\.category\)/);
  assert.doesNotMatch(SUPPORT + TOPICS, /account_deletion: "/);
});

test("the page is in the menu; sv / fr / en texts", () => {
  assert.ok(MENU.some((m) => m.id === "deleted-accounts" && m.path === "/deleted-accounts"));
  for (const [key, s, f] of [["Account deleted", "Konto raderat", "Compte supprimé"], ["Deleted accounts", "Raderade konton", "Comptes supprimés"], ["Closed, pending erase ({0} days left)", "Stängt, väntar på radering ({0} dagar kvar)", "Fermé, effacement en attente ({0} jours restants)"]] as const) {
    assert.equal((en as Record<string, string>)[key], key);
    assert.equal((sv as Record<string, string>)[key], s);
    assert.equal((fr as Record<string, string>)[key], f);
  }
});

test("owner \"Yes, 30 days alert\": the Support setting, the overdue mark on the ticket and the Alerts kind", async () => {
  const { KINDS } = await import("../alerts/engine.ts");
  const { LIVE_KIND_SOURCE } = await import("../alerts/reads.ts");
  const { settingsIssue } = await import("./supportDesk.ts");
  const { followUpText, FOLLOW_UP_DAYS_DEFAULT } = await import("./deletedAccounts.ts");
  assert.equal(FOLLOW_UP_DAYS_DEFAULT, C.supportDesk.settings.defaults.deletionFollowUpDays);
  assert.equal(FOLLOW_UP_DAYS_DEFAULT, 30);
  const kind = KINDS.find((k) => k.id === "deletion_follow_up");
  assert.ok(kind, "deletion_follow_up is an alert kind");
  assert.equal(kind.group, C.alertDesk.kindGroups.deletion_follow_up);
  assert.equal(kind.level, C.alertDesk.serverDetection.kindDefaults.deletion_follow_up.level);
  assert.equal((LIVE_KIND_SOURCE as Record<string, unknown>).deletion_follow_up, "server");
  const ENGINE = readFileSync(new URL("../alerts/engine.ts", import.meta.url), "utf8");
  assert.match(ENGINE, /ref\.ticketId && alert\.kind === "deletion_follow_up"\) return `\/tickets\/\$\{ref\.ticketId\}`/);
  const base = { country: "SE" as const, topics: [{ code: "help", on: true, firstReplyMin: 60, solveHours: 24 }] };
  assert.equal(settingsIssue({ ...base, deletionFollowUpDays: 30 }), null);
  assert.equal(settingsIssue({ ...base, deletionFollowUpDays: 0 }), "Deletion follow-up must be 1 to 365 days.");
  assert.equal(settingsIssue({ ...base, deletionFollowUpDays: 366 }), "Deletion follow-up must be 1 to 365 days.");
  const d = (iso: string) => iso.slice(0, 10);
  assert.equal(followUpText({ followUpDueAt: "2026-12-29T10:00:00Z", late: { followUp: true } }, d), "Overdue: follow up was due 2026-12-29");
  assert.equal(followUpText({ followUpDueAt: "2026-12-29T10:00:00Z", late: { followUp: false } }, d), "Follow up by 2026-12-29");
  assert.equal(followUpText({}, d), null);
  assert.match(SUPPORT, /deletionFollowUpDays/);
  assert.match(CHAT_MENU, /followUpText\(ticket/);
  for (const [key, s] of [["Account deletion follow-up overdue: {0}", "Uppföljning av raderat konto försenad: {0}"], ["Deletion follow-up alert after (days)", "Larm för uppföljning av raderat konto efter (dagar)"]] as const) assert.equal((sv as Record<string, string>)[key], s);
});

test("owner: a driver reactivated within 30 days shows \"Reactivated on <date>\" (status reactivated)", () => {
  const d = (iso: string) => iso.slice(0, 10);
  const r = row({ status: "reactivated", reactivatedAt: "2026-12-09T10:00:00Z", daysLeft: undefined });
  assert.equal(deletedStatusText(r, d), "Reactivated on 2026-12-09");
  assert.equal(deletedName(r), "Ali · drv_1");
  assert.deepEqual(C.deletionFollowUp.reactivation.includes("Riders: unchanged"), true);
  assert.equal((sv as Record<string, string>)["Reactivated on {0}"], "Återaktiverat {0}");
  assert.equal((fr as Record<string, string>)["Reactivated on {0}"], "Réactivé le {0}");
});
