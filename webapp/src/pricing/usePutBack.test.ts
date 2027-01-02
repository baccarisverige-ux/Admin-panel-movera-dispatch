import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

// usePutBack.ts names "./putBack" without its ending, as Vite allows; Node needs the ending.
registerHooks({ resolve: (name, context, next) => next(name === "./putBack" ? "./putBack.ts" : name, context) });
const { PutBackScope, usePutBack, usePutBackMemory } = await import("./usePutBack.ts");

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, window: globalThis, HTMLIFrameElement: class {} });
const nothing = () => undefined;
// The hooks run in React itself. Nothing is drawn, so the place to draw in only has to exist.
const place = () => ({ nodeType: 1, nodeName: "DIV", tagName: "DIV", addEventListener: nothing, removeEventListener: nothing, ownerDocument: { nodeType: 9, addEventListener: nothing, removeEventListener: nothing } });

type Box = ReturnType<typeof usePutBack<number>>;
type Look = { zone?: string; clean?: boolean; fee?: number };

/** A page that publishes, with one box "fee" in it. Without a `fee` the box is out of sight; the page stays. */
function openPage() {
  let box: Box | undefined;
  const Fee = ({ value }: { value: number }) => {
    const state = usePutBack(value, "fee");
    box = state;
    return null;
  };
  const Page = ({ zone = "Z1", clean = false, fee }: Look) =>
    createElement(PutBackScope, { value: usePutBackMemory(zone, clean) }, fee === undefined ? null : createElement(Fee, { value: fee }));
  const root = createRoot(place() as unknown as Element);
  const show = (look: Look): Box => {
    act(() => root.render(createElement(Page, look)));
    return box as Box;
  };
  return { show, close: () => act(() => root.unmount()) };
}

/** The draft holds `from`; a good amount `to` is typed and comes in. */
function typed(box: Box, from: number, to: number) {
  box.take(from, to);
  assert.equal(box.isPutBack(to), false);
}

test("on a page that publishes, the amount from before the changes comes back, also after the box was out of sight", () => {
  const page = openPage();
  const first = page.show({ fee: 12, clean: true });
  assert.equal(first.onPage, true);
  typed(first, 12, 1.5);
  page.show({ fee: 1.5 }); // from now on something waits to be published
  page.show({});
  const again = page.show({ fee: 1.5 });
  assert.notEqual(again, first, "the box was made anew");
  again.start(1.5); // a click into the box: on such a page it does not count as the amount to go back to
  assert.deepEqual(again.refuse(1.5), { value: 12 });
  assert.equal(again.isPutBack(12), true);
  page.close();
});

test("the memory stays while something waits to be published, and is empty as soon as nothing does", () => {
  const page = openPage();
  typed(page.show({ fee: 12 }), 12, 20);
  assert.deepEqual(page.show({ fee: 20 }).refuse(20), { value: 12 }, "still waiting: 12 counts");
  typed(page.show({ fee: 12 }), 12, 20);
  page.show({ fee: 20, clean: true }); // published as 20
  const box = page.show({ fee: 20 });
  typed(box, 20, 2);
  assert.deepEqual(box.refuse(2), { value: 20 }, "published: 20 counts");
  page.close();
});

test("the same box of another zone has its own amount", () => {
  const page = openPage();
  typed(page.show({ zone: "Z1", fee: 12 }), 12, 5);
  page.show({});
  const other = page.show({ zone: "Z2", fee: 5 });
  assert.equal(other.refuse(5), null, "Z2 was not changed");
  page.show({});
  assert.deepEqual(page.show({ zone: "Z1", fee: 5 }).refuse(5), { value: 12 });
  page.close();
});

test("outside such a page the amount at the last click into the box comes back", () => {
  let box: Box | undefined;
  const Fee = () => {
    const state = usePutBack(15, "fee");
    box = state;
    return null;
  };
  const root = createRoot(place() as unknown as Element);
  act(() => root.render(createElement(Fee)));
  const own = box as Box;
  assert.equal(own.onPage, false);
  own.start(30);
  typed(own, 30, 3);
  assert.deepEqual(own.refuse(3), { value: 30 });
  act(() => root.unmount());
});
