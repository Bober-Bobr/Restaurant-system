import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { getInviteSiteSlug, isInviteRootDomain, routerBasename } from './utils/subdomain';
import { applyAppTitle } from './utils/applyAppTitle';
import { publishedPage } from './utils/published';
import './index.css';

const queryClient = new QueryClient();

// Four roots, and the address picks one before anything else is downloaded:
// v-invite.uz shares no page with the rest, and the two PUBLISHED pages — a
// plaque, an invitation — are opened cold on guests' phones and get a root of
// their own, so neither downloads a whole product to draw one page. index.html
// recognises those two (utils/published.ts). None costs an extra round trip —
// `preloadRoot` in vite.config.ts has index.html start fetching the right one
// beside this file, not after it.
const published = publishedPage();
const Root = published?.kind === 'plaque'
  ? lazy(() => import('./vconnect/PlaqueRoot'))
  : published?.kind === 'invite'
    ? lazy(() => import('./vinvite/PublishedInviteRoot'))
    : isInviteRootDomain() || getInviteSiteSlug()
      ? lazy(() => import('./vinvite/InviteRoot'))
      : lazy(() => import('./app/App').then((m) => ({ default: m.App })));

// Before the first render, not in an effect: an effect runs after the first
// paint, so the tab would briefly show whatever index.html shipped with. The
// App re-applies this whenever the signed-in role changes.
applyAppTitle();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={routerBasename()}>
        <Suspense fallback={null}>
          <Root />
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
);
