import { describe, expect, it } from 'vitest';
import { RICH_TEMPLATES } from './templates';

// An IntersectionObserver measures what is left of an element AFTER its own
// clip-path. One that waits clipped to nothing is never on the screen, so the
// class that would open it never comes. It cost three designs, on the live
// site: every section title of one, and the whole countdown of another.

/** These are clipped shut on purpose: something around them is what is watched. */
const WATCHED_FROM_OUTSIDE: Record<string, string[]> = {
  'wedding-talbon': ['html.js .portrait-mask'],
  'wedding-dolcevita': ['.rv-rise', '.rv-pan'],
  'wedding-zermatt': ['.lift', '.wipe'],
};

const shut = (inset: string): boolean => {
  const v = inset.trim().split(/\s+/).map(parseFloat);
  const [top, right = top, bottom = top, left = right] = v as [number, number?, number?, number?];
  return top + bottom >= 82 || right + left >= 82;
};

describe('what waits to be revealed', () => {
  it('is never clipped out of its own observer’s sight', () => {
    for (const t of RICH_TEMPLATES) {
      const css = [...t.html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n').replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
      const bad = [...css.matchAll(/([^{}]+)\{[^{}]*clip-path:\s*inset\(([^)]*)\)/g)]
        .filter((m) => shut(m[2]!))
        .map((m) => m[1]!.replace(/\/\*[\s\S]*?\*\//g, '').trim())
        .filter((s) => !(WATCHED_FROM_OUTSIDE[t.id] ?? []).includes(s));
      expect(bad, t.id).toEqual([]);
    }
  });
});
