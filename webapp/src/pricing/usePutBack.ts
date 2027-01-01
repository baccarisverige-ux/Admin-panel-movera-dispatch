import { useCallback, useRef } from "react";

/**
 * While somebody types "1,500", the box reads "1,50" on the way and the draft takes it. When the finished text is
 * refused, the draft goes back to the amount from before the typing, so nothing half typed can be published later.
 */
export function usePutBack<T>(value: T, onChange: (value: T) => void) {
  const before = useRef(value);
  const put = useRef<{ value: T } | null>(null);
  /** True once, when the value that came back is the one put back here: the refused text then stays to be read. */
  const isPutBack = useCallback((next: T) => {
    const own = put.current !== null && put.current.value === next;
    put.current = null;
    return own;
  }, []);
  return {
    isPutBack,
    /** The box got the cursor: this is the amount to go back to. */
    start: () => {
      before.current = value;
    },
    /** A good amount was typed. */
    take: (next: T) => {
      put.current = null;
      onChange(next);
    },
    /** The text was refused. */
    refuse: () => {
      if (before.current === value) return;
      put.current = { value: before.current };
      onChange(before.current);
    },
  };
}
