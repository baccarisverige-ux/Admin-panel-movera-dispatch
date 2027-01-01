import { useState } from "react";
import { putBackState } from "./putBack";

/** putBack.ts for a money box: the same state object for as long as the box is on the screen. */
export function usePutBack<T>(value: T) {
  const [state] = useState(() => putBackState(value));
  return state;
}
