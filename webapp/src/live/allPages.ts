import { readUncounted } from "./listTotalParam.ts";
import type { LiveClient } from "./session.ts";
import type { MessageKey } from "../i18n/index.ts";

/** Row L-LISTS-4000: said once under a driver list that stopped at maxPages while the server had more. */
export const LIST_CUT_WORDS = "Only the first {0} drivers are listed." as const satisfies MessageKey;

/**
 * Order M2b (row L-ADMIN-200-DRIVERS): a list the server pages (at most `limit` per call, then nextCursor) read to its
 * end, the way api/promotions.ts listAllPromotions does. Stops after `maxPages` pages so a broken cursor cannot loop;
 * `cut` then says the server had more (row L-LISTS-4000), so the page can say the list is not whole.
 */
export async function readAllPages<T>(client: LiveClient, path: string, maxPages = 20): Promise<{ items: T[]; nextCursor: null; cut: boolean }> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const [route = "", search = ""] = path.split("?");
    const params = new URLSearchParams(search);
    if (cursor) params.set("cursor", cursor);
    const answer: { items?: T[]; nextCursor?: string | null } = await readUncounted(client, `${route}?${params.toString()}`);
    items.push(...(answer.items ?? []));
    cursor = answer.nextCursor ?? null;
    if (!cursor) break;
  }
  return { items, nextCursor: null, cut: cursor !== null };
}
