/**
 * ORDER 28 step 1b (ii) (owner 2 Jan 2027): what the browser keeps of a money request without an answer, so that a reload
 * or another tab of the same admin still knows it. Only the key, the path, the time, the amount and the name of the
 * command with its target's ids, under the admin's own id. Never the body: a reason or a note can hold a person's name,
 * and a code is a secret. One entry per request, so two tabs never write over each other.
 */
export type Money = { amountMinor: number; currency: string };
/** `lost`: its answer did not come. Without it the request is on its way in some tab. */
export type Kept = { intent: string; key: string; path: string; at: number; amount: Money | null; lost: boolean };
export type MoneyStorage = { readonly length: number; key: (index: number) => string | null; getItem: (name: string) => string | null; setItem: (name: string, value: string) => void; removeItem: (name: string) => void };

const PREFIX = "movera-admin-kept-money:";
/** The server knows a key for 24 hours (movera-server src/jobs/housekeeping.ts IDEMPOTENCY_KEY_TTL_MS). */
export const KEPT_MS = 24 * 60 * 60_000;

function browserStorage(): MoneyStorage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
let storage = browserStorage();
/** Tests only. */
export function setStorage(next: MoneyStorage | null): void {
  storage = next;
}

const nameOf = (owner: string, key: string): string => `${PREFIX}${owner}:${key}`;
/** The request's key when a storage name is one of a kept request. */
export const keptKeyOf = (name: string | null): string | null => (name?.startsWith(PREFIX) ? name.slice(name.lastIndexOf(":") + 1) : null);

function parse(text: string | null): Kept | null {
  try {
    const raw = JSON.parse(text ?? "") as Partial<Kept> | null;
    if (!raw || typeof raw.intent !== "string" || typeof raw.key !== "string" || typeof raw.path !== "string" || typeof raw.at !== "number") return null;
    const amount = raw.amount && typeof raw.amount.amountMinor === "number" && typeof raw.amount.currency === "string" ? raw.amount : null;
    return { intent: raw.intent, key: raw.key, path: raw.path, at: raw.at, amount, lost: raw.lost === true };
  } catch {
    return null;
  }
}

/** A browser that keeps nothing (blocked or full): the request is then known in its own tab only, as before. */
export function keep(owner: string, { intent, key, path, at, amount, lost }: Kept): void {
  if (!owner) return;
  try {
    storage?.setItem(nameOf(owner, key), JSON.stringify({ intent, key, path, at, amount, lost }));
  } catch {
    // Known in its own tab only.
  }
}

export function forget(owner: string, key: string): void {
  try {
    storage?.removeItem(nameOf(owner, key));
  } catch {
    // Nothing was kept.
  }
}

/** This admin's kept requests; those older than the server's key are removed. */
export function keptOf(owner: string, now: number): Kept[] {
  if (!owner || !storage) return [];
  const found: Kept[] = [];
  try {
    const names = Array.from({ length: storage.length }, (_, index) => storage!.key(index)).filter((name): name is string => name?.startsWith(`${PREFIX}${owner}:`) ?? false);
    for (const name of names) {
      const entry = parse(storage.getItem(name));
      if (!entry) continue;
      if (now - entry.at >= KEPT_MS) storage.removeItem(name);
      else found.push(entry);
    }
  } catch {
    return [];
  }
  return found.sort((a, b) => a.at - b.at);
}
