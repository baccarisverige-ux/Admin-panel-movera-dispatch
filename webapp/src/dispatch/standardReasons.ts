/**
 * C9: the apps' standard DRIVER cancel reasons (cancelReasonsDefault, the contract's lists in their order) that a
 * country's list does not hold, and where one goes when it is switched on again. Only the four driver groups; the
 * rider's list and the no-show reason are not touched.
 */
import { cancelReasonsDefault, type CancelGroupId, type CancelReason, type CancelReasonBook } from "./offers.ts";

export const STANDARD_DRIVER_GROUPS = ["driverBeforeTrip", "driverDuringTrip", "driverNextTrip", "scheduled"] as const satisfies readonly CancelGroupId[];
type DriverGroup = (typeof STANDARD_DRIVER_GROUPS)[number];
const isDriverGroup = (group: CancelGroupId): group is DriverGroup => (STANDARD_DRIVER_GROUPS as readonly string[]).includes(group);

/** The standard reasons of `group` whose code `list` does not hold, in standard order; none for any other group. */
export function missingStandard(group: CancelGroupId, list: readonly CancelReason[]): CancelReason[] {
  if (!isDriverGroup(group)) return [];
  const held = new Set(list.map((item) => item.code));
  return cancelReasonsDefault().groups[group].filter((item) => !held.has(item.code));
}

/**
 * `list` with `item` right after the nearest entry before it in `order` that the list holds; else right before the
 * nearest one after it; else at the end. An entry already in the list is not added twice.
 */
export function placed<T>(list: readonly T[], item: T, order: readonly string[], codeOf: (entry: T) => string): T[] {
  const code = codeOf(item);
  if (list.some((entry) => codeOf(entry) === code)) return [...list];
  const rank = order.indexOf(code);
  const next = [...list];
  if (rank !== -1) {
    for (let back = rank - 1; back >= 0; back -= 1) {
      const at = next.findIndex((entry) => codeOf(entry) === order[back]);
      if (at !== -1) { next.splice(at + 1, 0, item); return next; }
    }
    for (let ahead = rank + 1; ahead < order.length; ahead += 1) {
      const at = next.findIndex((entry) => codeOf(entry) === order[ahead]);
      if (at !== -1) { next.splice(at, 0, item); return next; }
    }
  }
  next.push(item);
  return next;
}

/** The standard order of a driver group's codes. */
export const standardOrder = (group: DriverGroup): string[] => cancelReasonsDefault().groups[group].map((item) => item.code);

/** `list` with the standard reason `item` switched on in its standard place. */
export const withStandard = (group: CancelGroupId, list: readonly CancelReason[], item: CancelReason): CancelReason[] => (isDriverGroup(group) ? placed(list, item, standardOrder(group), (entry) => entry.code) : [...list, item]);

/**
 * `was` plus the standard reasons that `now` switched on, with the app's own words (as `was` would show them). Used
 * only to find which words the admin changed: a reason that is only switched on writes none.
 */
export function withSwitchedOn(was: CancelReasonBook, now: CancelReasonBook): CancelReasonBook {
  const groups = { ...was.groups };
  for (const group of STANDARD_DRIVER_GROUPS) {
    let list = was.groups[group];
    for (const item of missingStandard(group, list)) if (now.groups[group].some((entry) => entry.code === item.code)) list = withStandard(group, list, item);
    groups[group] = list;
  }
  return { ...was, groups };
}
