// ── A published page, recognised before anything is downloaded ──────────────
// A plaque (v-connect.uz/<slug>), a flyer (event.v-menu.uz/<name>) and an
// invitation (v-invite.uz/<slug>) are the pages opened cold on a guest's phone. index.html recognises them while
// the HTML is still being read and does three things the bundle cannot do as
// early: it skips the designer's 26-family font stylesheet, preloads this
// page's own small root instead of a whole product, and STARTS THE REQUEST FOR
// THE PAGE'S DATA — so the round trip to the API runs beside the download of
// the scripts instead of after it.
//
// The rule lives once, in index.html, and leaves its answer on
// `window.__PUBLISHED__`; main.tsx and the pages read it from here. A second
// copy in TypeScript would be a second answer to the same question.
// `published.test.ts` runs that script against a list of addresses.

export type PublishedKind = 'plaque' | 'invite' | 'flyer';

export type PublishedPage = {
  kind: PublishedKind;
  slug: string;
  /** The page's data, already on its way. Rejects with `{ status }`. */
  data?: Promise<unknown>;
};

declare global {
  interface Window { __PUBLISHED__?: PublishedPage | null }
}

export function publishedPage(): PublishedPage | null {
  if (typeof window === 'undefined') return null;
  return window.__PUBLISHED__ ?? null;
}

/**
 * The early request for this page, handed out ONCE. A later fetch of the same
 * slug (a retry, a refetch on focus) must ask the server again rather than
 * re-read a response that may be stale.
 */
function takeEarly(kind: PublishedKind, slug: string): Promise<unknown> | null {
  const page = publishedPage();
  if (!page || page.kind !== kind || page.slug !== slug || !page.data) return null;
  const data = page.data;
  page.data = undefined;
  return data;
}

export class PublishedError extends Error {
  constructor(readonly status: number) { super(`HTTP ${status}`); }
}

/**
 * The page's data: the early request when there is one, else `fallback`.
 * A 4xx from the early request is the answer (the page does not exist); a
 * network failure is not, and is asked again — a guest on mobile data loses a
 * request now and then, and the first screen is the wrong place to give up.
 */
export async function fetchPublished<T>(kind: PublishedKind, slug: string, fallback: () => Promise<T>): Promise<T> {
  const early = takeEarly(kind, slug);
  if (early) {
    try {
      return (await early) as T;
    } catch (e) {
      const status = (e as { status?: number } | null)?.status ?? 0;
      if (status >= 400 && status < 500) throw new PublishedError(status);
    }
  }
  return fallback();
}
