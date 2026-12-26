import { ApiError, TIMEOUT_MESSAGE } from "../../api/httpClient.ts";
import { definiteAnswer } from "../../live/moneyKey.ts";
import { newKey } from "../../live/session.ts";
import type { SupportTicket } from "../../live/types.ts";
import { finishCall } from "./ticketState.ts";

/**
 * Words to a rider or a driver go out once. The same words to the same call keep their Idempotency-Key, and the body
 * that key belongs to, until the server has given a definite answer (moneyKey.ts definiteAnswer): a second press after
 * a lost answer gets the first one's answer back (movera-server http/idempotency.ts). Other words are another message,
 * with another key. Kept in this tab's memory; every sign-out empties it (answerDrafts.ts clearAnswerDrafts).
 */
type Client = { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T>; json: <T>(path: string) => Promise<T> };
/** By call and words. */
const open = new Map<string, { key: string; body: unknown }>();
const slot = (path: string, words: string) => `${path} ${words}`;

/** True while these words were sent to this call and nobody knows whether they arrived. */
const unsure = (path: string, text: string): boolean => open.has(slot(path, text));
export const forgetSends = (): void => open.clear();

/** No answer at all: the server may have saved it, so the page does not say that nothing was saved. */
function unconfirmed(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.status !== 0) return error;
  return new ApiError(0, TIMEOUT_MESSAGE, { ...(error.requestId ? { requestId: error.requestId } : {}), retryable: true });
}

/** `words`: what makes it the same message; an answer's status after it does not. */
export async function postOnce<T>(client: Pick<Client, "post">, path: string, body: unknown, words = JSON.stringify(body)): Promise<T> {
  const at = slot(path, words);
  const one = open.get(at) ?? { key: newKey(), body };
  open.set(at, one);
  try {
    const answer = await client.post<T>(path, one.body, one.key);
    open.delete(at);
    return answer;
  } catch (error) {
    if (definiteAnswer(error)) open.delete(at);
    throw unconfirmed(error);
  }
}

const ticketPath = (id: string) => `/admin/tickets/${encodeURIComponent(id)}`;
const replyPath = (id: string) => `${ticketPath(id)}/reply`;

/** Sends an answer. The same words of a finish whose answer was lost are not sent again when that finish did arrive. `whenEnded`: a page that writes nothing in an ended chat refuses there. */
export async function sendAnswer(client: Client, id: string, words: string, status: "pending" | "resolved" | "closed" = "pending", whenEnded?: () => never): Promise<void> {
  const text = words.trim();
  if (unsure(finishCall(id, text).path, text)) {
    const now = await client.json<SupportTicket>(ticketPath(id));
    const last = now.messages?.filter((message) => message.from === "support" && !message.auto).at(-1);
    if (now.status === "resolved" || now.status === "closed") {
      if (last?.text === text) return;
      whenEnded?.();
    }
  }
  await postOnce(client, replyPath(id), { text, status }, text);
}

/**
 * Ends a chat, with the written words if there are any. The same words of an answer whose reply was lost are made sure
 * of first (`onSent`: they are out), and the chat ends without them. `plain`: the call that ends it without words.
 */
export async function finishChat(client: Client, id: string, words: string, onSent: () => void, plain = finishCall(id, "")): Promise<void> {
  let text = words.trim();
  if (text && unsure(replyPath(id), text)) {
    await postOnce(client, replyPath(id), { text, status: "pending" }, text);
    onSent();
    text = "";
  }
  if (text) await postOnce(client, finishCall(id, text).path, { text }, text);
  else await client.post(plain.path, plain.body).catch((error: unknown) => { throw unconfirmed(error); });
  onSent();
}
