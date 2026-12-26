import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { ApiError } from "../api/httpClient.ts";
import { moveraCall } from "./moveraMessages.ts";
import { forgetMoveraSend, sendMovera } from "./moveraSend.ts";

/** One composed Movera message keeps one Idempotency-Key until the server answered or the message changed. */
const fail = (status: number) => new ApiError(status, "x", { code: "internal", retryable: false });
function server(answers: Array<Error | object>) {
  const keys: Array<string | undefined> = [];
  const post = async <T,>(_path: string, _body?: unknown, key?: string): Promise<T> => {
    keys.push(key);
    const answer = answers.shift() ?? { queued: 1 };
    if (answer instanceof Error) throw answer;
    return answer as T;
  };
  return { keys, client: { post } };
}
const all = (text: string) => moveraCall("all", [], "Info", text);
beforeEach(() => forgetMoveraSend());

test("no answer, a 5xx, 408, 429 or a lost sign-in keep the key; the answer ends it", async () => {
  const open = [0, 500, 503, 408, 429, 401];
  const s = server(open.map(fail));
  for (let k = 0; k < open.length; k++) await assert.rejects(sendMovera(s.client, all("Hello")));
  assert.deepEqual(await sendMovera(s.client, all("Hello")), { queued: 1 });
  assert.equal(new Set(s.keys).size, 1);
  assert.ok(s.keys[0]);
  await sendMovera(s.client, all("Hello"));
  assert.equal(new Set(s.keys).size, 2);
});

test("a refusal ends the key; another text or other drivers get a new one", async () => {
  const s = server([fail(400), fail(0), fail(0)]);
  await assert.rejects(sendMovera(s.client, all("Hello")));
  await assert.rejects(sendMovera(s.client, all("Hello")));
  await assert.rejects(sendMovera(s.client, all("Hello!")));
  await sendMovera(s.client, moveraCall("several", ["drv_1"], "Info", "Hello!"));
  assert.equal(new Set(s.keys).size, 4);
});

test("two presses at once are one request with one answer", async () => {
  const s = server([{ queued: 7 }]);
  assert.deepEqual(await Promise.all([sendMovera(s.client, all("Hello")), sendMovera(s.client, all("Hello"))]), [{ queued: 7 }, { queued: 7 }]);
  assert.equal(s.keys.length, 1);
});
