import { readUncounted } from "./listTotalParam.ts";
import type { LiveClient } from "./session.ts";

/**
 * Order M2b (row L-ADMIN-200-DRIVERS): a list the server pages (at most `limit` per call, then nextCursor) read to its
 * end, the way api/promotions.ts listAllPromotions does. Stops after `maxPages` pages so a broken cursor cannot loop.
 */
export async function readAllPages<T>(client: LiveClient, path: string, maxPages = 20): Promise<{ items: T[]; nextCursor: null }> {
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
  return { items, nextCursor: null };
}
