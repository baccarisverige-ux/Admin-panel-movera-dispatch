import type { ConfigHttp } from "./configDocs.ts";

const KEEP_MS = 10_000;

/**
 * Pages show prices and rules side by side, and both are read from the same app documents. `shown` answers a read asked
 * again within a few seconds from the first answer, for showing only: it is forgotten with every write, and a failed
 * read is never kept. `http` always asks the server: what a publish checks and starts from is read with it.
 */
export function sharedReads(from: ConfigHttp): { http: ConfigHttp; shown: ConfigHttp; forget: () => void } {
  const answers = new Map<string, { at: number; answer: Promise<unknown> }>();
  const forget = () => answers.clear();
  const writing = async <T,>(write: () => Promise<T>): Promise<T> => {
    forget();
    // Again when it is done: a read made while the write ran may hold the document from before it.
    try { return await write(); } finally { forget(); }
  };
  // Everything else the connection can answer (the server's version, the admin's role) stays as it is.
  const http: ConfigHttp = { ...from, json: (path) => from.json(path), put: (path, body, key) => writing(() => from.put(path, body, key)), post: (path, body, key) => writing(() => from.post(path, body, key)), ...(from.del ? { del: (path: string) => writing(() => from.del!(path)) } : {}) };
  const shown: ConfigHttp = {
    ...http,
    json: async <T,>(path: string) => {
      const kept = answers.get(path);
      if (kept && Date.now() - kept.at < KEEP_MS) return structuredClone(await kept.answer) as T;
      const answer = from.json<T>(path);
      const row = { at: Date.now(), answer };
      answers.set(path, row);
      try {
        return structuredClone(await answer);
      } catch (error) {
        if (answers.get(path) === row) answers.delete(path);
        throw error;
      }
    },
  };
  return { http, shown, forget };
}
