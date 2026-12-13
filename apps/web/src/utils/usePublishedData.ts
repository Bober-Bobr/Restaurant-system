import { useEffect, useState } from 'react';
import { fetchPublished, type PublishedKind } from './published';

// The one request a published page makes, without React Query: the page is
// mounted with React alone (publishedMount.tsx), and a library for one GET is
// weight on the screen that has to be fastest.
//
// Kept per kind and slug for the life of the page, so StrictMode's second
// effect run — and the fallback route that may mount the same page again —
// read the same answer instead of asking twice. A failure is forgotten, so a
// reload of the component can try again.

type State<T> = { data?: T; isLoading: boolean; isError: boolean };

const asked = new Map<string, Promise<unknown>>();

export function loadPublished<T>(kind: PublishedKind, slug: string, fallback: () => Promise<T>): Promise<T> {
  const key = `${kind}|${slug}`;
  let p = asked.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fetchPublished(kind, slug, fallback);
    asked.set(key, p);
    p.catch(() => asked.delete(key));
  }
  return p;
}

export function usePublishedData<T>(kind: PublishedKind, slug: string, fallback: () => Promise<T>): State<T> {
  const [state, setState] = useState<State<T>>({ isLoading: !!slug, isError: false });
  useEffect(() => {
    if (!slug) { setState({ isLoading: false, isError: true }); return; }
    let live = true;
    loadPublished(kind, slug, fallback).then(
      (data) => { if (live) setState({ data, isLoading: false, isError: false }); },
      () => { if (live) setState({ isLoading: false, isError: true }); },
    );
    return () => { live = false; };
    // `fallback` is a fresh closure each render; the request is keyed on kind+slug.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, slug]);
  return state;
}
