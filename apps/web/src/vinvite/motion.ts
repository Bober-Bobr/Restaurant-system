import { useCallback, useEffect, useRef } from 'react';

// ── Landing-page motion helpers ─────────────────────────────────────────────
// Everything here checks `prefers-reduced-motion` and degrades to the final
// state rather than to nothing — a visitor who asked for less movement still
// gets the whole page, just still.

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Reveal-on-scroll. Returns a ref callback: attach it to anything carrying a
 * `vi-r` class and it lifts into place once, the first time it is seen.
 *
 * One observer for the whole page, and elements register themselves as they
 * mount — so a section that appears later (a filtered list, a lazy route) is
 * picked up without re-scanning the document.
 *
 * The marker class is `vi-pre` (= not yet revealed) rather than a "revealed"
 * one, and it is only ever added and removed HERE. React owns `className`, so a
 * re-render that changes it — the pricing tiers do exactly this when the
 * featured tier moves — rewrites the class attribute and drops anything added
 * imperatively. Marking the *hidden* state means that accident fails safe: the
 * element is simply shown without its animation, instead of being stranded at
 * `opacity: 0` with the observer no longer watching it.
 */
export function useReveal() {
  const observer = useRef<IntersectionObserver | null>(null);

  const get = () => {
    if (observer.current) return observer.current;
    if (typeof IntersectionObserver === 'undefined') return null;
    observer.current = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.remove('vi-pre');
          observer.current?.unobserve(entry.target);
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -8% 0px' },
    );
    return observer.current;
  };

  useEffect(() => () => observer.current?.disconnect(), []);

  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    // Default to a rise if the caller did not pick a direction, so `ref={reveal}`
    // alone is enough.
    if (!el.classList.contains('vi-r')) el.classList.add('vi-r', 'vi-r-up');
    // No observer support, or movement declined: leave it visible.
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') return;
    // Hide it now. Ref callbacks run during commit, before paint, so the
    // element never appears at full opacity first.
    el.classList.add('vi-pre');
    get()?.observe(el);
  }, []);
}
