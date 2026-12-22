import { DEFAULT_MESSAGES } from "./defaults.ts";
import { AutoMessagesConflict, FREE_AFTER_DEFAULT, type AutoMessagesAdapter, type AutoMessagesSave, type AutoMessagesSaved, type Country } from "./model.ts";

/**
 * Stand-in for the server until the contract is there: keeps everything in memory, for tests only. The page takes its
 * adapter as a required prop, so this one can never end up in the panel by default and look as if it saved.
 */
export function standInAdapter({ isSuper }: { isSuper: boolean }): AutoMessagesAdapter & { saves: AutoMessagesSave[]; saveAsSomebodyElse: (country: Country) => void } {
  const store = new Map<Country, AutoMessagesSaved>();
  const saves: AutoMessagesSave[] = [];
  const read = (country: Country) => store.get(country) ?? { country, rev: 1, messages: structuredClone([...DEFAULT_MESSAGES]), freeAfterMinutes: FREE_AFTER_DEFAULT };
  return {
    saves,
    saveAsSomebodyElse: (country) => void store.set(country, { ...read(country), rev: read(country).rev + 1 }),
    load: async (country) => structuredClone(read(country)),
    save: async (body) => {
      saves.push(structuredClone(body));
      const before = read(body.country);
      if (body.expectedRev !== before.rev) throw new AutoMessagesConflict("version_mismatch");
      if (body.freeAfterMinutes !== undefined && !isSuper) throw new Error("forbidden");
      const next = { country: body.country, rev: before.rev + 1, messages: body.messages, freeAfterMinutes: body.freeAfterMinutes ?? before.freeAfterMinutes };
      store.set(body.country, structuredClone(next));
      return structuredClone(next);
    },
  };
}
