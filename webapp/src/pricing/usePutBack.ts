import { createContext, useContext, useEffect, useState } from "react";
import { putBackState, type Kept } from "./putBack";

const PutBackContext = createContext<{ kept: Kept; scope: string } | null>(null);

/** Around the number boxes of a page that publishes: every refused text in them is put back (putBack.ts). */
export const PutBackScope = PutBackContext.Provider;

/** The page's memory; empty again as soon as nothing waits to be published. `scope`: the zone that is shown. */
export function usePutBackMemory(scope: string, clean: boolean) {
  const [kept] = useState<Kept>(() => new Map());
  useEffect(() => {
    if (clean) kept.clear();
  }, [kept, clean]);
  return { kept, scope };
}

/** putBack.ts for one box. `onPage` is false outside such a page: there the amount at the last click into the box counts. */
export function usePutBack<T>(value: T, box: string) {
  const page = useContext(PutBackContext);
  const [state] = useState(() => {
    if (page) return { ...putBackState(value, page.kept, `${page.scope}|${box}`), onPage: true, start: () => undefined };
    return { ...putBackState(value), onPage: false };
  });
  return state;
}
