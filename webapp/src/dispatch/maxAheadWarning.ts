/**
 * Contract v0.18.227 step B BOOK-MAX-6-DAYS (contract.json#bookLater.maxAheadWarning / maxAheadSix, owner 2026-12-16): a
 * card hold lasts until the card network's capture_before (7 days at most; 5 days assumed when Stripe does not say), and
 * a ride whose hold would end before pickup gets one new hold about 1 day before pickup. Above 6 days that new hold is
 * always needed. Shown under "Book up to, days ahead" while the value is above 6. The text is the owner's, word for word.
 */
export const MAX_AHEAD_WARNING_ABOVE = 6;
export const MAX_AHEAD_WARNING = "Card hold lasts about 7 days; a new hold is placed 1 day before pickup." as const;

/** The warning for a zone's maxAheadDays, or null at 6 days or less. */
export function maxAheadWarning(days: number): typeof MAX_AHEAD_WARNING | null {
  return days > MAX_AHEAD_WARNING_ABOVE ? MAX_AHEAD_WARNING : null;
}
