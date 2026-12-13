import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './published.css';

// ── How a published page starts ─────────────────────────────────────────────
// A plaque, a flyer or an invitation is opened cold on a guest's phone, so it
// is mounted with React and nothing else: no router, no React Query, no sign-in
// store, no admin stylesheet (see main.tsx). Each page fetches its one piece of
// data itself (utils/usePublishedData.ts), and the request is usually already
// answered — index.html asked for it while the scripts were downloading.
export function mountPublished(page: ReactNode): void {
  const el = document.getElementById('root');
  if (!el) return;
  createRoot(el).render(<StrictMode>{page}</StrictMode>);
}
