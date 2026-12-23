/**
 * Page job (owner 2026-12-23 19:28): no half table that looks whole. A list read once (one page, e.g. limit 200) whose
 * answer still has a nextCursor says so under the list. English key and its value; the page translates (trx).
 */
export function moreNote(page: { items?: readonly unknown[]; nextCursor?: string | null } | undefined): { text: string; args: string[] } | null {
  if (!page?.nextCursor) return null;
  return { text: "Only the first {0} are shown. There are more on the server.", args: [String(page.items?.length ?? 0)] };
}
