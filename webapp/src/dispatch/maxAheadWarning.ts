/**
 * Contract v0.18.227 step B BOOK-MAX-6-DAYS (contract.json#bookLater.maxAheadWarning, owner 2026-12-16): a card hold lasts
 * about 7 days, so a zone that books further ahead than 6 days relies on the new hold placed about 1 day before pickup.
 * Shown under "Book up to, days ahead" while the value is above 6. The text is the contract's, word for word.
 */
export const MAX_AHEAD_WARNING_ABOVE = 6;
export const MAX_AHEAD_WARNING = "Card hold lasts about 7 days; a new hold is placed 1 day before pickup." as const;

/** The warning for a zone's maxAheadDays, or null at 6 days or less. */
export function maxAheadWarning(days: number): typeof MAX_AHEAD_WARNING | null {
  return days > MAX_AHEAD_WARNING_ABOVE ? MAX_AHEAD_WARNING : null;
}
