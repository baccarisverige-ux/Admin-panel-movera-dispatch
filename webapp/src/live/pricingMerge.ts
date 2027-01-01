import { withPickupLock, pickupLockOutgoing } from "../pricing/pickupLock.ts";
import type { ZoneBook } from "../pricing/zonePricing.ts";
import { bookOfPricing, changedByBoth, patchChanged, pricingDocumentOf, SettingsChanged, type Doc, type Published } from "./configDocs.ts";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * v0.18.259: fees.cleaningClaims is written as one object when written at all. Only what is missing is filled in: a part
 * that is there is the live document's own, or what the admin changed.
 */
export function wholeCleaningClaims(merged: Record<string, unknown>, built: Record<string, unknown>): void {
  const fees = merged["fees"] as Record<string, unknown> | undefined;
  const whole = (built["fees"] as Record<string, unknown> | undefined)?.["cleaningClaims"];
  if (fees && fees["cleaningClaims"] !== undefined && whole !== undefined) fees["cleaningClaims"] = { ...structuredClone(whole as Doc), ...(fees["cleaningClaims"] as Doc) };
}

/**
 * MONEY: what one zone's (or Standard's) press publishes = what is live NOW with only the values this admin changed.
 * A value another admin published since the edit began stays; when both changed the SAME value it is SettingsChanged and
 * nothing is written. `start`: the copy the edit began from (null = nothing was published, undefined = not known),
 * `now`: what is published at the press, `prior`: the page's book before the edit, `edited`: the book as edited.
 */
export function pricingToPublish(id: string, start: Published | null | undefined, now: Published | null, prior: ZoneBook, edited: ZoneBook): { current: Published | null; document: Doc; removeKeys: string[]; unchanged: boolean } {
  const base = now?.document ?? null;
  const first = start ? bookOfPricing(start.document, prior, start.usesStandard === true) : prior;
  const before = pricingDocumentOf(first, id, base);
  const built = pricingDocumentOf(edited, id, base);
  if (start !== undefined && base && changedByBoth(start?.document ?? {}, base, before, built)) throw new SettingsChanged();
  // v0.18.222 (contract.json#pickupLock): the served pickupLock (with its source) is never sent back as is; it is written
  // only when edited or the document's own, and "Use country standard" names it in removeKeys. Not edited = as it is now.
  let lock = edited.fees.pickupLock;
  const served = now ? bookOfPricing(now.document, prior, now.usesStandard === true).fees.pickupLock : lock;
  if (same(first.fees.pickupLock, lock)) lock = served;
  else if (start && !same(first.fees.pickupLock, served) && !same(pickupLockOutgoing(served), pickupLockOutgoing(lock))) throw new SettingsChanged();
  const merged = base ? patchChanged(base, before, built) : built;
  // v0.18.259: once any part of fees.cleaningClaims is written, the whole object goes (on, chargeOn, askWithinHours),
  // never a half object; untouched, nothing is added (an older server keeps its document as it is).
  wholeCleaningClaims(merged, built);
  const { document, removeKeys } = withPickupLock(merged, lock);
  // What is live in the form it is written: the served distance that is only the default is not part of the document.
  const current = now?.liveDocument ? { ...now, liveDocument: withPickupLock(now.liveDocument, served).document } : now;
  return { current, document, removeKeys, unchanged: same(before, built) && same(first.fees.pickupLock, edited.fees.pickupLock) };
}
