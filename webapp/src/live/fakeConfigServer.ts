import { marketOfZone } from "../markets/markets.ts";
import type { ConfigHttp, Doc } from "./configDocs.ts";

/**
 * Test helper (node --test only, never bundled): the server's config documents in memory, with the rules the admin
 * depends on (movera-server src/config/service.ts): a zone without its own live document uses its country's Standard;
 * a publish is the next version above the zone's own and its Standard's; History is newest first and carries the note;
 * Restore publishes an old version again when expectedVersion is the live one (else 409); Go back to Standard removes
 * the zone's own document and re-stamps the Standard. History and Restore take `country` (server commit fad59d5);
 * `{ countryHistory: false }` is the server before it (400 for a country).
 */
type Entry = { version: number; publishedAt: string; publishedBy: string; note?: string; action: "publish" | "restore"; restoredFrom?: number; document: Doc };
type Row = { draftVersion: number; draft: Doc | null; live: { version: number; document: Doc } | null; history: Entry[] };
export type FakeCall = { method: string; path: string; body?: unknown };
/** `older`: that many published versions below the live one, one a minute from 2026-10-01 (a long History, SF-A3). */
type Seed = { liveVersion: number; document: Doc; draftVersion?: number; older?: number };

const refuse = (status: number, reason: string) => Object.assign(new Error(reason), { status, reason });
const standardOf = (id: string) => (/^standard-/.test(id) ? null : `standard-${marketOfZone(id)?.id ?? "SE"}`);

export function fakeConfigServer(seed: Record<string, Seed>, options: { /** The server before contract v0.18.348: it does not say what is live beside a draft. */ liveDocument?: boolean; countryHistory?: boolean; by?: string; failHistory?: (path: string) => boolean } = {}) {
  const calls: FakeCall[] = [];
  const rows = new Map<string, Row>();
  let clock = Date.parse("2026-11-16T06:00:00Z");
  const stamp = () => new Date((clock += 1000)).toISOString();
  for (const [key, item] of Object.entries(seed)) {
    const history: Entry[] = item.liveVersion > 0 ? [{ version: item.liveVersion, publishedAt: "2026-11-02T13:44:16.078Z", publishedBy: "seed", action: "publish", document: { ...item.document, version: item.liveVersion } }] : [];
    for (let back = 1; back <= Math.min(item.older ?? 0, item.liveVersion - 1); back += 1) {
      history.push({ version: item.liveVersion - back, publishedAt: new Date(Date.parse("2026-10-01T00:00:00Z") + (item.liveVersion - back) * 60_000).toISOString(), publishedBy: "seed", note: "Pricing update", action: "publish", document: { ...item.document, version: item.liveVersion - back } });
    }
    rows.set(key, { draftVersion: item.draftVersion ?? item.liveVersion + 1, draft: item.document, live: item.liveVersion > 0 ? { version: item.liveVersion, document: item.document } : null, history });
  }
  const scope = (doc: string, from: { zoneId?: string | null; country?: string | null }) => {
    if (Boolean(from.zoneId) === Boolean(from.country)) throw refuse(400, "scope_required");
    return `${doc}:${from.zoneId ?? `standard-${from.country}`}`;
  };
  const parts = (key: string) => ({ doc: key.slice(0, key.indexOf(":")), id: key.slice(key.indexOf(":") + 1) });
  const standardLive = (key: string) => {
    const { doc, id } = parts(key);
    const standard = standardOf(id);
    return standard ? rows.get(`${doc}:${standard}`)?.live ?? null : null;
  };
  function publish(key: string, note: string | undefined, restoredFrom?: number): { version: number } {
    const row = rows.get(key)!;
    const version = Math.max(row.live?.version ?? 0, standardLive(key)?.version ?? 0) + 1;
    const document = { ...row.draft!, version };
    row.live = { version, document };
    row.draftVersion += 1;
    row.history.unshift({ version, publishedAt: stamp(), publishedBy: options.by ?? "adm_1", ...(note ? { note } : {}), action: restoredFrom ? "restore" : "publish", ...(restoredFrom ? { restoredFrom } : {}), document });
    return { version };
  }
  /** runIdempotent (movera-server src/http/idempotency.ts): the same key gives the first answer again; only answers are kept. */
  const answers = new Map<string, { request: string; answer: unknown }>();
  async function once<T>(key: string | undefined, path: string, body: unknown, work: () => Promise<T>): Promise<T> {
    const request = JSON.stringify([path, body]);
    const kept = key ? answers.get(key) : undefined;
    if (kept && kept.request !== request) throw refuse(409, "idempotency_key_reused");
    if (kept) return structuredClone(kept.answer) as T;
    const answer = await work();
    if (key) answers.set(key, { request, answer });
    return answer;
  }
  const http: ConfigHttp = {
    json: async <T,>(path: string) => {
      calls.push({ method: "GET", path });
      const url = new URL(`http://x${path}`);
      // Only the config documents live here; every other list of the server (dispatch tools, categories) is not found.
      if (!url.pathname.startsWith("/admin/config/")) throw refuse(404, "not_found");
      const [, , , doc, tail] = url.pathname.split("/");
      const country = url.searchParams.get("country");
      if (tail === "history") {
        if (country && options.countryHistory === false) throw refuse(400, "invalid_body");
        if (options.failHistory?.(path)) throw refuse(503, "unavailable");
        const row = rows.get(scope(doc!, { zoneId: url.searchParams.get("zoneId"), country }));
        // Newest first; `cursor` = the last version of the page before (movera-server configHistory).
        const cursor = url.searchParams.get("cursor");
        const limit = Number(url.searchParams.get("limit") ?? 50);
        const rest = (row?.history ?? []).filter((entry) => !cursor || entry.version < Number(cursor));
        return { items: rest.slice(0, limit), nextCursor: rest.length > limit ? String(rest[limit - 1]!.version) : null } as T;
      }
      if (tail) throw refuse(404, "not_found");
      const key = scope(doc!, { zoneId: url.searchParams.get("zoneId"), country });
      const row = rows.get(key);
      const standard = standardLive(key);
      const zone = !parts(key).id.startsWith("standard-");
      if (row && (row.live || row.draft)) return { version: row.draftVersion, liveVersion: row.live?.version ?? 0, ...(zone ? { usesStandard: !row.live && Boolean(standard) } : {}), document: structuredClone(row.draft ?? row.live!.document), ...(row.live && options.liveDocument !== false ? { liveDocument: structuredClone(row.live.document) } : {}) } as T;
      if (standard) return { version: 1, liveVersion: 0, usesStandard: true, document: structuredClone(standard.document) } as T;
      throw refuse(404, "config_not_found");
    },
    put: async <T,>(path: string, body: unknown, idempotencyKey?: string) => once(idempotencyKey, path, body, async () => {
      calls.push({ method: "PUT", path, body });
      const input = body as { expectedVersion: number; zoneId?: string; country?: string; document: Doc };
      const key = scope(path.split("/")[3]!, input);
      const row = rows.get(key) ?? { draftVersion: 1, draft: null, live: null, history: [] };
      if (row.draftVersion !== input.expectedVersion) throw refuse(409, "version_mismatch");
      rows.set(key, { ...row, draftVersion: row.draftVersion + 1, draft: input.document });
      return { version: row.draftVersion + 1 } as T;
    }),
    post: async <T,>(path: string, body: unknown, idempotencyKey?: string) => once(idempotencyKey, path, body, async () => {
      calls.push({ method: "POST", path, body });
      const [, , , doc, action] = path.split("/");
      const input = body as { expectedVersion: number; zoneId?: string; country?: string; version?: number; note?: string };
      const key = scope(doc!, input);
      const row = rows.get(key);
      if (action === "publish") {
        if (!row || row.draftVersion !== input.expectedVersion) throw refuse(409, "draft_changed");
        return publish(key, input.note) as T;
      }
      if (action === "restore") {
        if (!row?.live || row.live.version !== input.expectedVersion) throw refuse(409, "live_changed");
        const old = row.history.find((entry) => entry.version === input.version);
        if (!old) throw refuse(404, "version_not_found");
        row.draft = old.document;
        return publish(key, input.note ?? `Restore version ${input.version}`, input.version) as T;
      }
      if (action === "use-standard") {
        const standardKey = `${doc}:${standardOf(parts(key).id)}`;
        const standard = rows.get(standardKey);
        if (!row?.live) throw refuse(409, "already_standard");
        if (row.draftVersion !== input.expectedVersion) throw refuse(409, "draft_changed");
        if (!standard?.live) throw refuse(409, "standard_not_published");
        const version = Math.max(standard.live.version, row.live.version) + 1;
        rows.set(key, { draftVersion: 1, draft: null, live: null, history: row.history });
        standard.live = { version, document: { ...standard.live.document, version } };
        standard.history.unshift({ version, publishedAt: stamp(), publishedBy: options.by ?? "adm_1", note: `re-stamped: ${parts(key).id} went back to the standard`, action: "publish", document: standard.live.document });
        return { version } as T;
      }
      throw refuse(404, "not_found");
    }),
  };
  return {
    http,
    calls,
    /** The live version of a document, or 0 when the scope has none of its own. */
    live: (key: string) => rows.get(key)?.live?.version ?? 0,
    liveDocument: (key: string) => rows.get(key)?.live?.document ?? null,
    history: (key: string) => rows.get(key)?.history ?? [],
    /** What was sent that changes the server, as "METHOD path scope". */
    writes: () => calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path} ${(c.body as { zoneId?: string }).zoneId ?? `country=${(c.body as { country?: string }).country}`}`),
  };
}
