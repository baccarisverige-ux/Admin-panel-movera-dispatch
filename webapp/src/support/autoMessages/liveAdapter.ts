import { ApiError } from "../../api/httpClient.ts";
import type { SupportSettings } from "../../live/types.ts";
import { AutoMessagesConflict, type AutoMessagesAdapter, type AutoMessagesSaved, type Country } from "./model.ts";
import { onlyOwnSavesBetween } from "./drafts.ts";
import { say } from "./texts.ts";

type Client = { json: <T>(path: string) => Promise<T>; put: <T>(path: string, body: unknown) => Promise<T> };

/**
 * The server (contract v0.18.231, contract.json#supportDesk.autoMessages and #supportDesk.autoFree). The messages are
 * part of SupportSettings, which is saved as a whole with one rev: the topics, ready replies and follow-up days go back
 * exactly as they are stored now. They are read again right before the save; when anything in Settings was saved after
 * the admin's version by somebody else, nothing is sent and the page says so. B11: versions made only by this page's own
 * Support settings saves (which keep the stored messages) are not somebody else: the messages go on the newest one.
 */
export function liveAdapter(client: Client): AutoMessagesAdapter {
  const read = (country: Country) => client.json<SupportSettings>(`/admin/support/settings?country=${country}`);
  return {
    load: async (country) => savedOf(country, await read(country)),
    save: async ({ country, expectedRev, messages, autoFreeMinutes }) => {
      const stored = await read(country);
      const storedRev = stored.rev ?? 1;
      if (storedRev !== expectedRev && !onlyOwnSavesBetween(country, expectedRev, storedRev)) throw new AutoMessagesConflict("version_mismatch");
      const { topics, replies, deletionFollowUpDays } = stored;
      try {
        return savedOf(country, await client.put<SupportSettings>("/admin/support/settings", {
          country, expectedRev: storedRev, topics, replies: replies ?? [],
          ...(deletionFollowUpDays !== undefined ? { deletionFollowUpDays } : {}),
          autoMessages: messages,
          ...(autoFreeMinutes !== undefined ? { autoFreeMinutes } : {}),
        }));
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) throw new AutoMessagesConflict("version_mismatch");
        throw error;
      }
    },
  };
}

/** A server without the fields (older than v0.18.231) is said so: the panel never fills in messages of its own. */
function savedOf(country: Country, settings: SupportSettings): AutoMessagesSaved {
  if (!settings.autoMessages || settings.autoFreeMinutes === undefined) throw new Error(say("notYet"));
  return { country, rev: settings.rev ?? 1, messages: settings.autoMessages, autoFreeMinutes: settings.autoFreeMinutes };
}
