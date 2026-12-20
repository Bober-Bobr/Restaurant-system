import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { getInviteSiteSlug, isCompanyHost, isInviteRootDomain, routerBasename } from './utils/subdomain';
import { applyAppTitle } from './utils/applyAppTitle';
import './index.css';

// ── Everything that is not a published page ─────────────────────────────────
// The products — admin apps, kiosk, catering sites, the v-invite app, the
// v-connect builder — with the providers they share. main.tsx loads this only
// when index.html did not recognise a published plaque, flyer or invitation.
const queryClient = new QueryClient();

// Three roots, and the hostname picks one: v-invite.uz shares no page with the
// rest, and the Company Owner's app must not bring the admin app to a phone.
// None costs an extra round trip — `preloadRoot` in vite.config.ts has
// index.html start fetching the right one beside the entry, not after it.
const Root = isInviteRootDomain() || getInviteSiteSlug()
  ? lazy(() => import('./vinvite/InviteRoot'))
  : isCompanyHost() ? lazy(() => import('./company/CompanyRoot'))
  : lazy(() => import('./app/App').then((m) => ({ default: m.App })));

// Before the first render, not in an effect: an effect runs after the first
// paint, so the tab would briefly show whatever index.html shipped with. The
// App re-applies this whenever the signed-in role changes.
applyAppTitle();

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
