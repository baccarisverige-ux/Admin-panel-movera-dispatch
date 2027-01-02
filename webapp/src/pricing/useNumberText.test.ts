import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { act, createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";

// useNumberText.ts names its neighbours without their ending, as Vite allows; Node needs it, and cannot read a .tsx file.
const ENDING: Record<string, string> = { "./putBack": ".ts", "./numberInput": ".ts", "./usePutBack": ".ts", "../ui/fieldErrors": ".tsx" };
registerHooks({
  resolve: (name, context, next) => next(name in ENDING ? name + ENDING[name] : name, context),
  load: (url, context, next) => (url.endsWith("/ui/fieldErrors.tsx")
    ? { format: "module", shortCircuit: true, source: transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic" }).code }
    : next(url, context)),
});
const { useNumberText } = await import("./useNumberText.ts");
const { FieldErrorScope } = (await import(new URL("../ui/fieldErrors.tsx", import.meta.url).href)) as { FieldErrorScope: ComponentType<{ value: (id: string, problem: string | null) => void }> };

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, window: globalThis, HTMLIFrameElement: class {} });
const nothing = () => undefined;
// The hook runs in React itself. Nothing is drawn, so the place to draw in only has to exist.
const place = () => ({ nodeType: 1, nodeName: "DIV", tagName: "DIV", addEventListener: nothing, removeEventListener: nothing, ownerDocument: { nodeType: 9, addEventListener: nothing, removeEventListener: nothing } });

type Options = { value: number | null; decimals?: number; disabled?: boolean };

/** A form with one box "Days": what it sends to the draft, and what it tells the page's Save. */
function openBox(first: Options) {
  let options = first;
  let now: ReturnType<typeof useNumberText> | undefined;
  const sent: (number | null)[] = [];
  const problems = new Map<string, string>();
  const report = (id: string, problem: string | null) => void (problem ? problems.set(id, problem) : problems.delete(id));
  const Days = () => {
    now = useNumberText({ ...options, label: "Days", onChange: (value) => { sent.push(value); options = { ...options, value }; } });
    return null;
  };
  const root = createRoot(place() as unknown as Element);
  const show = () => act(() => root.render(createElement(FieldErrorScope, { value: report }, createElement(Days))));
  show();
  return {
    sent,
    problems: () => [...problems.values()],
    text: () => now!.box.value,
    now: () => now!,
    focus: () => act(() => now!.box.onFocus()),
    type: (value: string) => { act(() => now!.box.onChange({ target: { value } })); show(); },
    set: (next: Partial<Options>) => { options = { ...options, ...next }; show(); },
    close: () => act(() => root.unmount()),
  };
}

test("a comma and a point are the same number, and an empty box is no number", () => {
  const box = openBox({ value: 2 });
  assert.equal(box.text(), "2");
  box.type("6,5");
  assert.equal(box.text(), "6,5", "what was typed stays as it was typed");
  box.type("7.25");
  box.type("");
  assert.deepEqual(box.sent, [6.5, 7.25, null]);
  assert.deepEqual(box.problems(), []);
  assert.equal(box.now().box.inputMode, "decimal");
  box.close();
});

test("a text that can mean two numbers: it stays to be read, the draft goes back, and Save waits until it is right", () => {
  const box = openBox({ value: 12 });
  box.focus();
  box.type("1,5");
  box.type("1,500");
  assert.equal(box.text(), "1,500");
  assert.deepEqual(box.sent, [1.5, 12], "1.5 came in on the way; 12 is back");
  assert.ok(box.now().refused);
  assert.equal(box.now().box["aria-invalid"], true);
  assert.deepEqual(box.problems(), [`Days: ${box.now().refused}`]);
  box.type("1500");
  assert.deepEqual(box.sent, [1.5, 12, 1500]);
  assert.equal(box.now().refused, null);
  assert.deepEqual(box.problems(), []);
  box.close();
});

test("a whole number takes digits only", () => {
  const box = openBox({ value: 3, decimals: 0 });
  box.type("10.000");
  assert.equal(box.now().refused, "Enter a whole number.");
  box.type("10000");
  assert.deepEqual(box.sent, [10000]);
  assert.equal(box.now().box.inputMode, "numeric");
  box.close();
});

test("the saved value is never refused, a new one from outside is shown, and a closed or locked box holds no Save", () => {
  const box = openBox({ value: 1.234 }); // saved before two decimals were the most
  assert.equal(box.text(), "1.234");
  assert.equal(box.now().refused, null);
  assert.deepEqual(box.problems(), []);
  box.set({ value: 8 });
  assert.equal(box.text(), "8");
  box.type("1,500");
  assert.equal(box.problems().length, 1);
  box.set({ disabled: true });
  assert.equal(box.now().refused, null);
  assert.deepEqual(box.problems(), []);
  box.set({ disabled: false });
  assert.equal(box.problems().length, 1);
  box.close();
  assert.deepEqual(box.problems(), []);
});

test("a whole number with a comma is asked again and not read as a smaller one", () => {
  const box = openBox({ value: 3, decimals: 0 });
  box.type("10,000");
  assert.equal(box.now().refused, "Enter a whole number.");
  assert.equal(box.text(), "10,000");
  assert.deepEqual(box.sent, []);
  box.close();
});

test("a number below 0 is refused", () => {
  const box = openBox({ value: 3 });
  box.type("-4");
  assert.equal(box.now().refused, "Must be 0 or more.");
  assert.deepEqual(box.sent, []);
  box.close();
});

test("a click into the box remembers the value it holds now: that one comes back after a refused text", () => {
  const box = openBox({ value: 12 });
  box.type("20");
  box.focus();
  box.type("1,5");
  box.type("1,500");
  assert.deepEqual(box.sent, [20, 1.5, 20], "20, the value at the click, and not 12 from before it");
  box.close();
});
