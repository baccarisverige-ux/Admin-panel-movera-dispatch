/**
 * The search limit (owner 2026-12-22), DispatchDocument.searchStopAfterMin: a ride "now" with no driver ends by itself this
 * many minutes after its search started. Whole minutes, 5 to 120, default 15. Kept here until the contract copy has it.
 */
export const SEARCH_STOP = { min: 5, max: 120, default: 15 } as const;

export const isSearchStop = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= SEARCH_STOP.min && value <= SEARCH_STOP.max;
