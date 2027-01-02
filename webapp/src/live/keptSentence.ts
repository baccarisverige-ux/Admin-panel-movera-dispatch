import { useSyncExternalStore } from "react";
import { MoneyHeldError, stillKept, subscribeHeld } from "./moneyKey.ts";

/**
 * ORDER 28c: "An earlier request got no answer. Choose what to do with it in the box at the top first." stands only while
 * that request is kept. It ends here, in the box or in another tab: the sentence goes too. Any other error or text stays.
 */
export function useKept<T>(said: T): T | null {
  const now = (): boolean => !(said instanceof MoneyHeldError) || stillKept(said);
  return useSyncExternalStore(subscribeHeld, now, now) ? said : null;
}
/** What a screen keeps to say: its own text, or the stopped press itself, so that its sentence can end. */
export type Said = string | MoneyHeldError;
export const saidOf = (error: unknown, text: (error: unknown) => string): Said => (error instanceof MoneyHeldError ? error : text(error));
export function useSaid(said: Said): string {
  const now = useKept(said);
  return now instanceof MoneyHeldError ? now.message : now ?? "";
}
