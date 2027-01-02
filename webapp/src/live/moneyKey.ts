import { ApiError, TIMEOUT_MESSAGE } from "../api/httpClient.ts";
import { tr } from "../i18n/index.ts";
import { IN_USE, TOO_OLD_MS, forget, keep, keptKeyOf, keptOf, setStorage, withKey, type Kept, type Money, type MoneyStorage } from "./moneyStore.ts";
import { SignInEnded, newKey } from "./session.ts";

/**
 * L-ADMIN-MONEY-SENT-TWICE (CRITICAL, leading 11:59; supervisor's NO on #519) and L's NO on 7aa14640 ("WRONG AMOUNT").
 * A money command keeps ONE open request per command and target until the server gives a definite answer: the same
 * Idempotency-Key AND the same body (the server replays its first answer only for an identical body, movera-server
 * src/http/idempotency.ts). The open request is tied to its body:
 *   - a press with the same form (expectedVersion and secondFactor aside: a re-read and a code change them) within
 *     OPEN_MS sends the first request again, as it was: the money moves once (only after a refusal that ran nothing it
 *     carries the code typed now);
 *   - a press whose form differs, or any press after OPEN_MS, sends NOTHING: it throws MoneyHeldError and the request
 *     waits in heldMoneyRequests() until the admin picks "send the earlier one again" (resendHeld: the first body, the
 *     first key; the done text says the amount sent). It leaves only when that gets its answer.
 * The whole request is kept in this browser tab (module memory): a re-read or a remount keeps it. After a reload, and in
 * the admin's other tabs, it is known by what the browser keeps (moneyStore.ts: never the body), so the same form sends
 * nothing there either; only the tab that pressed can send it again. It ends with its answer, in all tabs, or
 * with the server's word on what became of it ("drop it" asks: settleHeld). From 23 hours on the server may have forgotten
 * its key: then it is never sent again nor asked about, and "drop it" lets it go by hand (dropHeld).
 */
export const OPEN_MS = 15 * 60_000;

type MoneyClient = { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T>; /** The sign-in of the page that pressed is over (session.ts). */ ended?: () => boolean };
type Open = { owner: string; key: string; body: unknown; sig: string; path: string; at: number; client: MoneyClient; held: boolean; /** Sends without an answer yet. */ flying: number; /** One send ended without saying whether the server ran it. */ lost: boolean; /** One send may have done something (neverRan). */ maybeRan: boolean; /** A send got no answer: the other tabs show it (`lost` is only about the code). */ noAnswer: boolean; /** The server said it can no longer tell what became of it. */ old: boolean };
const open = new Map<string, Open>();
/**
 * A kept request belongs to the admin who pressed (owner 2 Jan 2027): only they see it and only they can send it, also
 * when another admin signs in on the same tab. The session says who is signed in (session.ts); "" = nobody.
 */
let owner = "";
const mine = (intent: string): string => `${owner} ${intent}`;
export function setMoneyOwner(adminId: string | null): void {
  if (owner === (adminId ?? "")) return;
  owner = adminId ?? "";
  notify();
}
export const moneyOwner = (): string => owner;
/** A request on its way in another tab counts as lost after this time (a press waits 30 s for its answer). */
const ON_ITS_WAY_MS = 60_000;
/** This admin's requests that only the browser knows: made before a reload or in another tab. */
const elsewhere = (): Kept[] => keptOf(owner).filter((kept) => open.get(mine(kept.intent))?.key !== kept.key);
/** Every key this module made: the session sends a money POST only with one of these (isMoneyKey). */
const issued = new Set<string>();
export const isMoneyKey = (key: string | undefined): boolean => typeof key === "string" && issued.has(key);

/**
 * Supervisor's NO on 2e842038: a money command is found by its method and path (and, for an offer, a money part in its
 * body), wherever the path is built. The session refuses such a POST without a key from here (session.ts).
 */
const MONEY_PATH = /^\/admin\/(?:trips\/[^/]+\/(?:refund|driver-pay|driver-bonus|adjust|reverse-no-show)|riders\/[^/]+\/(?:wallet-credit|fees\/[^/]+\/(?:stripe-refund|mark-paid))|drivers\/[^/]+\/(?:paid-movera|payout-adjustments)|payouts(?:\/runs\/approve|\/[^/]+\/paid)?|refunds\/(?:card-failed\/[^/]+\/(?:let-rider-choose|given-back)|[^/]+\/paid)|approvals\/[^/]+\/(?:approve|reject)|cleaning-claims\/[^/]+\/(?:approve|refuse))\/?(?:\?.*)?$/;
const OFFER_PATH = /^\/admin\/trips\/[^/]+\/(?:assign|radar-group)\/?$/;
export function isMoneyCall(method: string, path: string, body: unknown): boolean {
  if (method.toUpperCase() !== "POST") return false;
  if (MONEY_PATH.test(path)) return true;
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  return OFFER_PATH.test(path) && b["driverBonus"] !== undefined && b["driverBonus"] !== null;
}

const ACTIONS: Array<[RegExp, string]> = [
  [/\/refund$/, "Refund"], [/\/driver-pay$/, "Driver pay change"], [/\/driver-bonus$/, "Money added for the driver"], [/\/adjust$/, "Fare change"],
  [/\/reverse-no-show$/, "Reverse no-show"], [/\/wallet-credit$/, "Wallet credit"], [/\/stripe-refund$/, "Fee refund to the card"], [/\/mark-paid$/, "Fee marked as paid"],
  [/\/paid-movera$/, "Driver paid Movera"], [/\/payout-adjustments$/, "Payout adjustment"], [/\/payouts\/runs\/approve$/, "Payout run approval"],
  [/\/payouts\/[^/]+\/paid$/, "Payout marked as paid"], [/\/refunds\/[^/]+\/paid$/, "Refund marked as paid"], [/\/let-rider-choose$/, "Card refund: let the rider choose"], [/\/given-back$/, "Card refund given back by hand"],
  [/\/cleaning-claims\/[^/]+\/approve$/, "Cleaning fee: approve the claim"], [/\/cleaning-claims\/[^/]+\/refuse$/, "Cleaning fee: refuse"],
  [/\/approve$/, "Approve"], [/\/reject$/, "Reject"], [/\/(assign|radar-group)$/, "Offer with money added"], [/\/payouts$/, "Payout"],
];
const TARGETS: Array<[RegExp, string]> = [
  [/^\/admin\/trips\/([^/]+)/, "Ride {0}"], [/^\/admin\/riders\/([^/]+)/, "Rider {0}"], [/^\/admin\/drivers\/([^/]+)/, "Driver {0}"],
  [/^\/admin\/approvals\/([^/]+)/, "Approval {0}"], [/^\/admin\/payouts\/(?!runs)([^/]+)\/paid/, "Payout {0}"], [/^\/admin\/refunds\/card-failed\/([^/]+)/, "Card refund {0}"],
  [/^\/admin\/refunds\/([^/]+)/, "Refund {0}"], [/^\/admin\/cleaning-claims\/([^/]+)/, "Cleaning claim {0}"],
];
/** What a held request does, in English keys (the box translates): the action and its ride / rider / driver. */
export function whatOf(path: string): { action: string; target: string | null; targetKey?: string; targetId?: string } {
  const clean = path.split("?")[0]!;
  const action = ACTIONS.find(([re]) => re.test(clean))?.[1] ?? "Payment";
  const hit = TARGETS.map(([re, words]) => [clean.match(re), words] as const).find(([m]) => m);
  if (!hit) return { action, target: null };
  const id = decodeURIComponent(hit[0]![1]!);
  return { action, target: hit[1].replace("{0}", id), targetKey: hit[1], targetId: id };
}
const listeners = new Set<() => void>();
let clock: () => number = Date.now;

/** Tests only. */
export function setMoneyClock(next: () => number): void {
  clock = next;
}
/** Tests only: the browser's storage. */
export function setMoneyStorage(next: MoneyStorage | null): void {
  setStorage(next);
}
/** Another tab wrote or removed a kept request: one that ended there (this name, no value) ends here too. */
export function storedMoneyChanged(name: string | null, value: string | null, before: string | null = null): void {
  const key = keptKeyOf(name);
  if (key === null && name !== null) return;
  if (key !== null) for (const [at, o] of open) if (o.key === key) {
    if (value === null) open.delete(at);
    else o.old ||= keptOf(o.owner).some((kept) => kept.key === key && kept.old);
  }
  notify();
  // A request that got its answer at once is shown by its own form; the record is read again only for a lost one.
  if ((value ?? before)?.includes('"lost":false') !== true) recordChanged(value === null ? null : keptOf(owner).find((kept) => kept.key === key)?.path ?? null);
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => storedMoneyChanged(event.key, event.newValue, event.oldValue));
  // A tab that closes or reloads never gets its answer: what was on its way is lost now.
  window.addEventListener("pagehide", () => { for (const [name, o] of open) keepOpen(name, o, true); });
}
/** Time passes: a request on its way counts as lost, one of 23 hours ago can only be dropped. */
export const lookAgain = (): void => notify();

/** `id`: an answer was lost, only the pages of that ride, rider or driver read again; null = what became of it is known, all do. */
type RecordListener = (id: string | null) => void;
const recordListeners = new Set<RecordListener>();
/**
 * Told when a page may show old numbers (here or in another tab). After a lost answer the lists stay as they are: the form
 * of the press can be open in a row, and a row that leaves would take the form and its message away.
 */
export function subscribeRecord(listener: RecordListener): () => void {
  recordListeners.add(listener);
  return () => recordListeners.delete(listener);
}
function recordChanged(lostPath: string | null): void {
  const id = lostPath === null ? null : whatOf(lostPath).targetId;
  if (id !== undefined) for (const listener of recordListeners) listener(id);
}

/** Tests only: start from nothing. */
export function forgetMoneyKeys(): void {
  open.clear();
  notify();
}
function notify(): void {
  for (const listener of listeners) listener();
}
export function subscribeHeld(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The body without what a re-read or a second factor changes. */
function signature(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) return JSON.stringify(body ?? {});
  const rest: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  delete rest["expectedVersion"];
  delete rest["secondFactor"];
  return JSON.stringify(rest);
}
/** The amount a body sends, when it names one ({ amount: Money } or { amountMinor, currency }). */
export function amountOf(body: unknown): Money | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const a = (b["amount"] ?? b["change"]) as Record<string, unknown> | undefined;
  if (a && typeof a["amountMinor"] === "number" && typeof a["currency"] === "string") return { amountMinor: a["amountMinor"], currency: a["currency"] };
  if (typeof b["amountMinor"] === "number" && typeof b["currency"] === "string") return { amountMinor: b["amountMinor"], currency: b["currency"] };
  return null;
}

/**
 * Definite = the server decided: a 2xx, or a 4xx that is not 408, 429 or a reused key. No answer (0), a 5xx, 408, 429
 * and 409 idempotency_key_reused leave the request open.
 */
export function definiteAnswer(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error instanceof SignInEnded) return error.answered;
  if (error.status < 400 || error.status >= 500) return false;
  if (error.status === 401 || error.status === 408 || error.status === 429) return false;
  return error.reason !== "idempotency_key_reused";
}

/**
 * The server refused the request before it ran anything: too busy, too many attempts, signed out. Nothing is kept under
 * its key then (movera-server src/http/idempotency.ts), so the next press may carry another code under the same key.
 */
function ranNothing(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 429 || (error.status === 503 && error.reason === "server_busy"));
}
/**
 * ORDER 28b: the server did nothing, for sure: signed out, too many attempts, or too busy (then the whole command is taken
 * back; proven per money command on the server). Not the fee refund to the card: that one calls the card company on its way.
 */
const neverRan = (error: unknown, path: string): boolean => ranNothing(error) && !((error as ApiError).status === 503 && /\/stripe-refund$/.test(path));
/** Every send so far did nothing and none is on its way: a changed form may take its place. */
const replaceable = (o: Open): boolean => o.flying === 0 && !o.maybeRan && !asked.has(o.key);
/** The kept body with the second factor typed now. */
function withCode(kept: unknown, now: unknown): unknown {
  const secondFactor = (now as { secondFactor?: unknown } | null | undefined)?.secondFactor;
  return secondFactor && kept && typeof kept === "object" ? { ...kept, secondFactor: structuredClone(secondFactor) } : kept;
}

/** A press that was stopped: an earlier request of this command got no answer, and this press is not the same one. */
export class MoneyHeldError extends Error {
  readonly intent: string;
  /** The key of the request it waits for. */
  readonly key: string;
  /** The stopped press was that very request again: nothing else frees the form, so its reason stands until it ends. */
  readonly same: boolean;
  constructor(intent: string, key: string, same = false) {
    super(tr("An earlier request got no answer. Choose what to do with it in the box at the top first."));
    this.intent = intent;
    this.key = key;
    this.same = same;
  }
}
/**
 * The request a stopped press waits for is still kept, here or in another tab. Another form's press is free as soon as the
 * request may be replaced; the same form's is not (ORDER 28d).
 */
export function stillKept(stopped: MoneyHeldError): boolean {
  for (const o of open.values()) if (o.key === stopped.key) return o.owner === owner && (stopped.same || !replaceable(o));
  return elsewhere().some((kept) => kept.key === stopped.key);
}

/** `canSend`: the whole request is in this tab and the server still knows its key. `canDrop`: the server may not, so it is let go by hand. */
export type HeldRequest = { intent: string; key: string; path: string; amount: Money | null; at: number | null; canSend: boolean; canDrop: boolean; action: string; target: string | null; targetKey?: string; targetId?: string };
export function heldMoneyRequests(): HeldRequest[] {
  const here = [...open.entries()].filter(([, o]) => (o.held || (o.noAnswer && o.maybeRan)) && o.owner === owner).map(([name, o]) => ({ intent: intentOf(name, o), key: o.key, path: o.path, amount: amountOf(o.body), at: o.at, canSend: !tooOld(o), canDrop: tooOld(o), ...whatOf(o.path) }));
  const other = elsewhere().filter((kept) => kept.lost || kept.at === null || clock() - kept.at > ON_ITS_WAY_MS).map((kept) => ({ intent: kept.intent, key: kept.key, path: kept.path, amount: kept.amount, at: kept.at, canSend: false, canDrop: tooOld(kept), ...whatOf(kept.path) }));
  return [...here, ...other];
}

const intentOf = (name: string, o: Open): string => name.slice(o.owner.length + 1);
function keepOpen(name: string, o: Open, lost: boolean): void {
  keep(o.owner, { intent: intentOf(name, o), key: o.key, path: o.path, at: o.at, amount: amountOf(o.body), lost, old: o.old });
}
/** A time in the future (the page's clock was set back) says nothing about the age: it counts as not readable. */
const tooOld = ({ at, old }: { at: number | null; old: boolean }): boolean => old || at === null || clock() < at || clock() - at >= TOO_OLD_MS;
function end(name: string, o: Open): void {
  if (open.get(name) === o) open.delete(name);
  forget(o.owner, o.key);
}

/** The keys the server is being asked about in this tab. */
const asked = new Set<string>();

async function send<T>(name: string, o: Open): Promise<T> {
  if (asked.has(o.key)) throw new MoneyHeldError(intentOf(name, o), o.key, true);
  o.flying += 1;
  keepOpen(name, o, o.noAnswer);
  try {
    const answer = await withKey(o.key, "shared", () => o.client.post<T>(o.path, o.body, o.key));
    if (answer === IN_USE) throw new MoneyHeldError(intentOf(name, o), o.key, true);
    end(name, o);
    notify();
    if (o.noAnswer) recordChanged(null);
    return answer;
  } catch (error) {
    if (definiteAnswer(error)) end(name, o);
    else if (open.get(name) === o) { o.noAnswer = true; keepOpen(name, o, true); }
    if (!ranNothing(error)) o.lost = true;
    if (!neverRan(error, o.path)) o.maybeRan = true;
    notify();
    if (o.noAnswer) recordChanged(definiteAnswer(error) ? null : o.path);
    throw error;
  } finally {
    o.flying -= 1;
  }
}

/**
 * POST a money command. `intent` names the command and its target (e.g. "refund:T2001"), never the amount.
 */
/**
 * L's NO on a3e07315: the kept request's NAME is the command and its target, made from the path here, never by the
 * caller. The same driver-bonus sent from the bonus box and from a reservation raise is one kept request. An approval's
 * Approve and Reject are one name (approvals/{id}); the path compare then holds the other decision and asks.
 */
export function nameOf(path: string, body?: unknown): string {
  const clean = path.split("?")[0]!.replace(/\/+$/, "");
  const approval = clean.match(/^(\/admin\/approvals\/[^/]+)\/(?:approve|reject)$/) ?? clean.match(/^(\/admin\/cleaning-claims\/[^/]+)\/(?:approve|refuse)$/);
  // L (safe side): the two paths whose target is in the body (a payout of one driver and period; a run of one country
  // and period) name it, so one driver's open payout never holds another's.
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const field = (key: string) => String(b[key] ?? "");
  if (clean === "/admin/payouts") return `POST ${clean} driver=${field("driverId")} from=${field("from")} to=${field("to")}`;
  if (clean === "/admin/payouts/runs/approve") return `POST ${clean} country=${field("country")} periodEnd=${field("periodEnd")}`;
  return `POST ${approval ? approval[1] : clean}`;
}

/** `_caller` is kept for reading only (who sent it); the name comes from the path (nameOf). */
export async function moneyPost<T>(client: MoneyClient, _caller: string, path: string, body: unknown): Promise<T> {
  // Pressed under a sign-in that is over: nothing goes, and nothing is kept in the next admin's name.
  if (client.ended?.()) throw new SignInEnded();
  const intent = nameOf(path, body);
  const now = clock();
  const name = mine(intent);
  let earlier = open.get(name);
  if (earlier && replaceable(earlier) && (earlier.path !== path || earlier.sig !== signature(body))) {
    end(name, earlier);
    notify();
    earlier = undefined;
  }
  if (earlier) {
    // Supervisor's NO: the method and path are part of the request (Approve and Reject share one name).
    const same = earlier.path === path && earlier.sig === signature(body);
    if (earlier.held || !same || now - earlier.at > OPEN_MS) {
      earlier.held = true;
      notify();
      throw new MoneyHeldError(intent, earlier.key, same);
    }
    // From the moment it is sent the request may have gone through, and only the same bytes get the first answer. Another
    // code goes only when every send so far was refused before it ran anything.
    if (earlier.flying === 0 && !earlier.lost) earlier.body = withCode(earlier.body, body);
    earlier.client = client;
    return send<T>(name, earlier);
  }
  // Pressed before a reload or in another tab: its body is not known here, so nothing is sent.
  const there = elsewhere().find((kept) => kept.intent === intent);
  if (there) {
    notify();
    throw new MoneyHeldError(intent, there.key);
  }
  // The body is kept as a deep copy: sent again it gives the same JSON bytes (key order is kept).
  const key = newKey();
  issued.add(key);
  const fresh: Open = { owner, key, body: structuredClone(body ?? {}), sig: signature(body), path, at: now, client, held: false, flying: 0, lost: false, maybeRan: false, noAnswer: false, old: false };
  open.set(name, fresh);
  return send<T>(name, fresh);
}

/** "Send the earlier one again": the first body with the first key. `amount` = what that request sends. */
export async function resendHeld(intent: string, client?: MoneyClient): Promise<{ answer: unknown; amount: Money | null }> {
  const name = mine(intent);
  const o = open.get(name);
  if (!o) return { answer: null, amount: null };
  if (tooOld(o)) {
    notify();
    throw new MoneyHeldError(intent, o.key);
  }
  if (client) o.client = client; // the one that pressed may belong to an earlier sign-in of the same admin
  const answer = await send<unknown>(name, o);
  return { answer, amount: amountOf(o.body) };
}

export const SETTLE_PATH = "/admin/request-keys/settle";
export type Settled = { outcome: "ran"; answer: unknown; amount: Money | null } | { outcome: "never_ran" | "let_go" | "too_old" };
/**
 * "Drop it" (owner 2 Jan 2027, "Ask server first"; contract.json#settleRequestKey): what became of the request with this key.
 * ran: its first answer, as if it had just come. never_ran / let_go: the key is dead at the server, so the form is free.
 * Both end it in every tab. too_old: the server cannot say; it stays, and from now on only dropHeld ends it. Anything else
 * (busy, no answer) throws and changes nothing. A request the server may have forgotten is never asked about.
 */
export async function settleHeld(client: MoneyClient, key: string): Promise<Settled> {
  const asker = owner;
  const mineNow = (): Kept | undefined => keptOf(asker).find((kept) => kept.key === key);
  const here = [...open.entries()].find(([, o]) => o.key === key && o.owner === asker);
  const entry = here ? { at: here[1].at, old: here[1].old, amount: amountOf(here[1].body) } : mineNow();
  if (!entry || entry.at === null || tooOld(entry)) {
    notify();
    return { outcome: "too_old" };
  }
  const waits = new MoneyHeldError(here ? intentOf(here[0], here[1]) : key, key);
  if (asked.has(key) || (here && here[1].flying > 0)) throw waits;
  const { at, amount } = entry;
  asked.add(key);
  try {
    const answer = await withKey(key, "exclusive", async () => {
      // The admin may have changed while the lock was asked for: another admin's "never ran" says nothing about this key.
      if (owner !== asker) throw waits;
      return client.post<{ outcome?: unknown; answer?: unknown } | undefined>(SETTLE_PATH, { key, sentAgoMs: Math.floor(clock() - at) });
    });
    if (answer === IN_USE) throw waits;
    const outcome = answer?.outcome;
    if (outcome === "too_old") {
      if (here) here[1].old = true;
      const kept = mineNow();
      if (kept) keep(asker, { ...kept, old: true });
      return { outcome };
    }
    if (outcome !== "ran" && outcome !== "never_ran" && outcome !== "let_go") throw new ApiError(0, TIMEOUT_MESSAGE, { retryable: true });
    if (here) end(here[0], here[1]);
    forget(asker, key);
    recordChanged(null);
    return outcome === "ran" ? { outcome, answer: answer?.answer ?? null, amount } : { outcome };
  } finally {
    asked.delete(key);
    notify();
  }
}

/** "Drop it" by hand, only for a request the server may have forgotten: it is forgotten here and in the other tabs. */
export function dropHeld(intent: string): void {
  const name = mine(intent);
  const o = open.get(name);
  if (o && tooOld(o)) end(name, o);
  for (const kept of keptOf(owner)) if (kept.intent === intent && tooOld(kept)) forget(owner, kept.key);
  notify();
}

/** True while an earlier request of this money command has no answer: the next press is decided by its kept key. */
export function moneyOpen(path: string, body: unknown): boolean {
  if (!isMoneyCall("POST", path, body)) return false;
  const intent = nameOf(path, body);
  const here = open.get(mine(intent));
  return here ? !replaceable(here) : elsewhere().some((kept) => kept.intent === intent);
}

/** A POST that is a money command only sometimes (a reservation call, an offer with money added): moneyPost when it is. */
export function postMaybeMoney<T>(client: MoneyClient, intent: string, path: string, body: unknown): Promise<T> {
  return isMoneyCall("POST", path, body) ? moneyPost<T>(client, intent, path, body) : client.post<T>(path, body);
}
