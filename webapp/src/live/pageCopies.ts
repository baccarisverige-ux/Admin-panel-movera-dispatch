import { SettingsChanged, servedVersion, standardMoved, type ConfigDocName, type ConfigHttp, type Published } from "./configDocs.ts";

/**
 * One document as a page showed it, per zone or Standard. A publish starts from these copies and sends their versions,
 * so a change another admin published since is refused by the server (SettingsChanged), never written over.
 */
export function pageCopies(http: ConfigHttp, doc: ConfigDocName, read: (id: string) => Promise<Published | null>) {
  const copies = new Map<string, Published | null>();
  return {
    /** Reads it for showing. */
    async show(id: string): Promise<Published | null> {
      const copy = await read(id);
      copies.set(id, copy);
      return copy;
    },
    /** The published version shown per scope: the page keeps the one an edit was started from. */
    versions: (): Record<string, number> => Object.fromEntries([...copies].map(([id, copy]) => [id, servedVersion(copy)])),
    /** The copies a publish starts from, checked before the first write. `started`: the versions the edits began with. */
    async toPublish(ids: readonly string[], started: Record<string, number> = {}): Promise<Map<string, Published | null>> {
      const out = new Map<string, Published | null>();
      for (const id of ids) {
        const known = copies.has(id);
        const copy = known ? copies.get(id)! : await read(id);
        if (known && started[id] !== undefined && started[id] !== servedVersion(copy)) throw new SettingsChanged();
        if (await standardMoved(http, doc, id, copy)) throw new SettingsChanged();
        out.set(id, copy);
      }
      return out;
    },
    /** Published by the page itself (or another admin signed in): the next publish reads again. */
    forget: (id?: string) => (id === undefined ? copies.clear() : void copies.delete(id)),
  };
}
