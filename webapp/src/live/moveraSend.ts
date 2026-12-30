import { definiteAnswer } from "./moneyKey.ts";
import { newKey } from "./session.ts";

/**
 * One composed Movera message = one request (contract.json#driverNoticeGroups.moveraSend.bulk: the same Idempotency-Key
 * with the same body replays the first answer and sends nothing again). The key is kept until the server gave a definite
 * answer or the message (its text, title or recipients) changed; a press while it is being sent joins that send.
 * One rider's own call (POST /admin/riders/{riderId}/message) follows the same rule.
 * Kept for this browser tab (module memory), so closing and opening the box keeps it.
 */
type Client = { post: <T>(path: string, body?: unknown, idempotencyKey?: string) => Promise<T> };
type Open = { sig: string; key: string; running: Promise<unknown> | null };
let open: Open | null = null;

/** Tests only: start from nothing. */
export function forgetMoveraSend(): void {
  open = null;
}

export async function sendMovera<T>(client: Client, call: { path: string; body: Record<string, unknown> }): Promise<T> {
  const sig = JSON.stringify([call.path, call.body]);
  if (open?.sig !== sig) open = { sig, key: newKey(), running: null };
  const mine = open;
  if (mine.running) return mine.running as Promise<T>;
  const done = () => { if (open === mine) open = null; };
  const running = client.post<T>(call.path, call.body, mine.key);
  mine.running = running;
  try {
    const answer = await running;
    done();
    return answer;
  } catch (error) {
    mine.running = null;
    if (definiteAnswer(error)) done();
    throw error;
  }
}
