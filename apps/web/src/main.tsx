import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { getInviteSiteSlug, isInviteRootDomain, routerBasename } from './utils/subdomain';
import { applyAppTitle } from './utils/applyAppTitle';
import './index.css';

const queryClient = new QueryClient();

// Two roots, and the hostname picks one before anything else is downloaded:
// v-invite.uz shares no page with the rest. Neither costs an extra round trip —
// `preloadRoot` in vite.config.ts has index.html start fetching the right one
// beside this file, not after it.
const Root = isInviteRootDomain() || getInviteSiteSlug()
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
