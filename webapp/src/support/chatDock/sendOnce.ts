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
type Words = { text: string; status?: string };
const open = new Map<string, { key: string; body: Words }>();

/** True while these words were sent to this call and nobody knows whether they arrived. */
const unsure = (path: string, text: string): boolean => open.get(path)?.body.text === text;
export const forgetSends = (): void => open.clear();

/** No answer at all: the server may have saved it, so the page does not say that nothing was saved. */
function unconfirmed(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.status !== 0) return error;
  return new ApiError(0, TIMEOUT_MESSAGE, { ...(error.requestId ? { requestId: error.requestId } : {}), retryable: true });
}

async function postOnce(client: Client, path: string, body: Words): Promise<void> {
  const kept = open.get(path);
  const one = kept?.body.text === body.text ? kept : { key: newKey(), body };
  open.set(path, one);
  const done = () => { if (open.get(path) === one) open.delete(path); };
  try {
    await client.post(path, one.body, one.key);
    done();
  } catch (error) {
    if (definiteAnswer(error)) done();
    throw unconfirmed(error);
  }
}

const ticketPath = (id: string) => `/admin/tickets/${encodeURIComponent(id)}`;
const replyPath = (id: string) => `${ticketPath(id)}/reply`;

/** Sends an answer. The same words of a finish whose answer was lost are not sent again when that finish did arrive. */
export async function sendAnswer(client: Client, id: string, words: string, status: "pending" | "resolved" | "closed" = "pending"): Promise<void> {
  const text = words.trim();
  if (unsure(finishCall(id, text).path, text)) {
    const now = await client.json<SupportTicket>(ticketPath(id));
    const last = now.messages?.filter((message) => message.from === "support" && !message.auto).at(-1);
    if ((now.status === "resolved" || now.status === "closed") && last?.text === text) return;
  }
  await postOnce(client, replyPath(id), { text, status });
}

/**
 * Ends a chat, with the written words if there are any. The same words of an answer whose reply was lost are made sure
 * of first (`onSent`: they are out), and the chat ends without them. `plain`: the call that ends it without words.
 */
export async function finishChat(client: Client, id: string, words: string, onSent: () => void, plain = finishCall(id, "")): Promise<void> {
  let text = words.trim();
  if (text && unsure(replyPath(id), text)) {
    await postOnce(client, replyPath(id), { text });
    onSent();
    text = "";
  }
  if (text) await postOnce(client, finishCall(id, text).path, { text });
  else await client.post(plain.path, plain.body).catch((error: unknown) => { throw unconfirmed(error); });
  onSent();
}
