/**
 * While somebody types "1,500", the box reads "1,50" on the way and the draft takes it. When the finished text is
 * refused, the draft goes back to the amount from before the typing, so nothing half typed can be published later.
 */
export function putBackState<T>(first: T) {
  let before = first;
  let put: { value: T } | null = null;
  return {
    /** The box got the cursor: `value` is the amount to go back to. */
    start: (value: T) => {
      before = value;
    },
    /** A good amount was typed. */
    take: () => {
      put = null;
    },
    /** The text was refused: the amount to put back, or null when the draft still holds it. */
    refuse: (value: T): { value: T } | null => {
      if (before === value) return null;
      put = { value: before };
      return put;
    },
    /** True once, when the value that came in is the one put back here: the refused text then stays, to be read. */
    isPutBack: (value: T): boolean => {
      const own = put !== null && put.value === value;
      put = null;
      return own;
    },
  };
}
