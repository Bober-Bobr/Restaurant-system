// ── Undo ─────────────────────────────────────────────────────────────────────
// A step is something a person did, not a render: typing a name is one step
// however many letters it has, and so is a drag along a slider. Changes that
// carry the same tag and follow each other closely are folded into one.

export type History<T> = { past: T[]; now: T; future: T[]; tag: string | null; at: number };

/** Longer than a pause between letters, shorter than a change of mind. */
export const FOLD_MS = 900;
const LIMIT = 120;

export const startHistory = <T,>(now: T): History<T> => ({ past: [], now, future: [], tag: null, at: 0 });

export function record<T>(h: History<T>, next: T, tag: string | null, at: number): History<T> {
  if (next === h.now) return h;
  const fold = tag !== null && tag === h.tag && at - h.at < FOLD_MS && h.past.length > 0;
  return {
    past: fold ? h.past : [...h.past, h.now].slice(-LIMIT),
    now: next,
    // A new change after an undo abandons what was undone, as everywhere else.
    future: [],
    tag,
    at,
  };
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), now: prev, future: [h.now, ...h.future], tag: null, at: 0 };
}

export function redo<T>(h: History<T>): History<T> {
  const [next, ...future] = h.future;
  if (next === undefined) return h;
  return { past: [...h.past, h.now], now: next, future, tag: null, at: 0 };
}
