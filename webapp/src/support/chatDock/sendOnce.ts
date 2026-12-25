import { ApiError, TIMEOUT_MESSAGE } from "../../api/httpClient.ts";
import { definiteAnswer } from "../../live/moneyKey.ts";
import { newKey } from "../../live/session.ts";

/**
 * Words to a rider or a driver go out once. The same words to the same call keep their Idempotency-Key until the server
 * has given a definite answer (moneyKey.ts definiteAnswer), so a second press after a lost answer gets the first one's
 * answer back (movera-server http/idempotency.ts). Other words are another message, with another key.
 * Kept in this tab's memory; every sign-out empties it (answerDrafts.ts clearAnswerDrafts).
 */
type Client = { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T> };
const open = new Map<string, { key: string; words: string }>();

/** True while these words were sent to this call and nobody knows whether they arrived. */
export const unsure = (path: string, body: unknown): boolean => open.get(path)?.words === JSON.stringify(body);
export const forgetSends = (): void => open.clear();

/** No answer at all: the server may have saved it, so the page does not say that nothing was saved. */
export function unconfirmed(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.status !== 0) return error;
  return new ApiError(0, TIMEOUT_MESSAGE, { ...(error.requestId ? { requestId: error.requestId } : {}), retryable: true });
}

export async function postOnce(client: Client, path: string, body: { text: string }): Promise<void> {
  const words = JSON.stringify(body);
  const kept = open.get(path);
  const one = kept?.words === words ? kept : { key: newKey(), words };
  open.set(path, one);
  const done = () => { if (open.get(path) === one) open.delete(path); };
  try {
    await client.post(path, body, one.key);
    done();
  } catch (error) {
    if (definiteAnswer(error)) done();
    throw unconfirmed(error);
  }
}
