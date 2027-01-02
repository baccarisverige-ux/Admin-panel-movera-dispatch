/**
 * ORDER 28 step 1b (ii) (owner 2 Jan 2027): what the browser keeps of a money request without an answer, so that a reload
 * or another tab of the same admin still knows it. Only the key, the path, the time, the amount and the name of the
 * command with its target's ids, under the admin's own id. Never the body: a reason or a note can hold a person's name,
 * and a code is a secret. One entry per request, so two tabs never write over each other.
 */
export type Money = { amountMinor: number; currency: string };
/** `lost`: its answer did not come. Without it the request is on its way in some tab. */
export type Kept = { intent: string; key: string; path: string; /** When it was sent; null = not readable, so it counts as too old. */ at: number | null; amount: Money | null; lost: boolean; /** The server said it can no longer tell what became of it. */ old: boolean };
export type MoneyStorage = { readonly length: number; key: (index: number) => string | null; getItem: (name: string) => string | null; setItem: (name: string, value: string) => void; removeItem: (name: string) => void };

const PREFIX = "movera-admin-kept-money:";
/**
 * From this age a request is never sent again: the server keeps a key for 24 hours (movera-server src/jobs/housekeeping.ts
 * IDEMPOTENCY_KEY_TTL_MS) and itself calls a request too old after 23, so it could run as a new one.
 */
export const TOO_OLD_MS = 23 * 60 * 60_000;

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
    if (!raw || typeof raw.intent !== "string" || typeof raw.key !== "string" || typeof raw.path !== "string") return null;
    decodeURIComponent(raw.path); // a path that cannot be read (changed by hand) stops here, not in the box
    const at = typeof raw.at === "number" && !Number.isNaN(new Date(raw.at).getTime()) ? raw.at : null;
    const amount = raw.amount && typeof raw.amount.amountMinor === "number" && typeof raw.amount.currency === "string" ? raw.amount : null;
    return { intent: raw.intent, key: raw.key, path: raw.path, at, amount, lost: raw.lost === true, old: raw.old === true };
  } catch {
    return null;
  }
}

/** A browser that keeps nothing (blocked or full): the request is then known in its own tab only, as before. */
export function keep(owner: string, { intent, key, path, at, amount, lost, old }: Kept): void {
  if (!owner) return;
  try {
    storage?.setItem(nameOf(owner, key), JSON.stringify({ intent, key, path, at, amount, lost, ...(old ? { old } : {}) }));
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

/** This admin's kept requests, the oldest first. None ends by its age alone. */
export function keptOf(owner: string): Kept[] {
  if (!owner || !storage) return [];
  const found: Kept[] = [];
  try {
    const names = Array.from({ length: storage.length }, (_, index) => storage!.key(index)).filter((name): name is string => name?.startsWith(`${PREFIX}${owner}:`) ?? false);
    for (const name of names) {
      const entry = parse(storage.getItem(name));
      // An entry under another name than its own key's (changed by hand) could never be ended.
      if (entry && name === nameOf(owner, entry.key)) found.push(entry);
    }
  } catch {
    return [];
  }
  return found.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

export const IN_USE = Symbol("in use");
/**
 * One thing at a time for one key, in all tabs of this browser: requests with it share it, the question what became of it
 * (step 2) has it alone. In use otherwise: nothing runs and IN_USE is returned. A browser without locks: this tab only.
 */
export async function withKey<T>(key: string, mode: "shared" | "exclusive", work: () => Promise<T>): Promise<T | typeof IN_USE> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return work();
  let began = false;
  try {
    return await locks.request(`${PREFIX}${key}`, { mode, ifAvailable: true }, async (lock): Promise<T | typeof IN_USE> => {
      began = true;
      return lock ? work() : IN_USE;
    });
  } catch (error) {
    if (began) throw error;
    return work();
  }
}
