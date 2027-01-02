import { useState } from "react";

/**
 * A box whose text is sent to the server and then taken away (TEN OF TEN order 31b). The answer can come while the
 * next text is being typed: `taken`, called after the answer, empties the box only when nobody typed in it since the
 * send. Every typing makes a new entry, so the same text typed again counts as typed.
 */
export function useSentText<T = string>(empty: T): { text: T; type: (text: T) => void; touched: () => void; taken: () => void } {
  const [entry, setEntry] = useState({ text: empty });
  return {
    text: entry.text,
    type: (text) => setEntry({ text }),
    // For onInput of an amount: the same digits typed over the old ones give no onChange in React, yet they are typed.
    touched: () => setEntry((now) => ({ text: now.text })),
    // `entry` is the one of the moment the button was pressed; `now` the one of the moment the answer came.
    taken: () => setEntry((now) => (now === entry ? { text: empty } : now)),
  };
}
