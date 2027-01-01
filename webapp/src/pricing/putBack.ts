/** What a number box goes back to: `before`, and `last`, the value it held when it was looked at last. */
export type Kept = Map<string, { before: unknown; last: unknown }>;

/**
 * While somebody types "1,500", the box reads "1,50" on the way and the draft takes it; "150" % reads 15 on the way.
 * When the finished text is refused, the draft goes back to the amount from before the changes, so nothing half typed can
 * be published later. That amount is the published one (`was`) when the box knows it. A box without one (a row that is
 * new or counted by its place) goes back to the amount it had when it was first changed since the last publish: `kept`
 * remembers that for the whole page, also while the box is out of sight.
 */
export function putBackState<T>(first: T, kept: Kept = new Map([["", { before: first, last: first }]]), box = "") {
  let put: { value: T } | null = null;
  let typed = false;
  const entry = (value: T) => {
    let found = kept.get(box);
    // Another value than the last one seen came from elsewhere (discarded, a row above removed): that one counts now.
    if (!found || found.last !== value) {
      found = { before: value, last: value };
      kept.set(box, found);
    }
    return found;
  };
  return {
    /** A box outside a page that publishes: the amount at the click into it is the one to go back to. */
    start: (value: T) => void kept.set(box, { before: value, last: value }),
    /** A good amount was typed; `value` is the one the draft still holds. */
    take: (value: T, next: T) => {
      entry(value);
      typed = next !== value;
      put = null;
    },
    /** The text was refused: the amount to put back, or null when the draft holds it already. */
    refuse: (value: T, was?: T): { value: T } | null => {
      const found = entry(value);
      const back = was === undefined ? (found.before as T) : was;
      if (back === value) return null;
      found.last = back;
      put = { value: back };
      return put;
    },
    /** A value came in. True once, when it is the one put back here: the refused text then stays, to be read. */
    isPutBack: (value: T): boolean => {
      const own = put !== null && put.value === value;
      put = null;
      const found = kept.get(box);
      if (typed && found) found.last = value;
      typed = false;
      return own;
    },
  };
}
