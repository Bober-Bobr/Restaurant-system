import { Suspense, lazy, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { authService } from '../services/auth.service';
import { useAdminStore } from '../store/admin.store';
import { useAuthStore } from '../store/auth.store';
import { consumeHandoff } from '../utils/handoff';
import { locales } from '../utils/locale';
import { buildAbsoluteUrl } from '../utils/subdomain';
import { dropAllDrafts } from './noteModel';
import { useT, type StringKey } from './strings';
import logoSrc from '../assets/networking-logo-120.webp';
import './company.css';

/**
 * company.v-menu.uz — the Company Owner's app.
 *
 * A root of its own, chosen by hostname in appMain.tsx, so a phone opening it
 * never downloads the restaurant admin app. Each page is its own file too, and
 * the first one is fetched beside this file (`preloadRoot` in vite.config.ts).
 * Keep App.tsx, translate.ts and the charts out of this file's own imports:
 * `companyRoot.test.ts` walks them.
 */
const OverviewPage = lazy(() => import('./OverviewPage'));
const NotesPage = lazy(() => import('./NotesPage'));
const ReportsPage = lazy(() => import('./ReportsPage'));
const MorePage = lazy(() => import('./MorePage'));

// Before the first render, so the first requests already carry the session.
consumeHandoff();

const TABS: { to: string; key: StringKey; icon: React.ReactNode }[] = [
  // The notes lead: they are what the app opens on.
  { to: '/notes', key: 'nav_notes', icon: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7" /><path d="M9 16h5" /></> },
  { to: '/overview', key: 'nav_overview', icon: <><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></> },
  { to: '/reports', key: 'nav_reports', icon: <><circle cx="12" cy="12" r="9" /><path d="M12 3v9l7 5" /></> },
  { to: '/more', key: 'nav_more', icon: <><path d="M5 12h.01" /><path d="M12 12h.01" /><path d="M19 12h.01" /></> },
];

const toLogin = () => { window.location.href = buildAbsoluteUrl('/login'); };

export async function signOut(clearCache: () => void) {
  try { await authService.logout(); } catch { /* the session may already be gone */ }
  dropAllDrafts();
  clearCache();
  useAuthStore.getState().logout();
}

export default function CompanyRoot() {
  const { t, locale } = useT();
  const setLocale = useAdminStore((state) => state.setLocale);
  const allowed = useAuthStore((state) => !!state.accessToken && state.role === 'COMPANY_OWNER');
  const username = useAuthStore((state) => state.username);
  const queryClient = useQueryClient();

  // Also how an expired session ends: the HTTP client signs out, this notices.
  useEffect(() => { if (!allowed) toLogin(); }, [allowed]);
  if (!allowed) return null;

  const tabs = TABS.map((tab) => (
    <NavLink key={tab.to} to={tab.to} className="co-tab">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{tab.icon}</svg>
      <span>{t(tab.key)}</span>
    </NavLink>
  ));

  return (
    <div className="adm-bg co-root">
      <header className="co-top">
        {/* The 120px copy: the full mark is fifteen times the size. */}
        <img className="co-logo" src={logoSrc} alt="V-menu" width={36} height={36} />
        <strong className="co-brand">{username}</strong>
        <nav className="co-nav-wide">{tabs}</nav>
        <div className="co-langs" role="group" aria-label={t('language')}>
          {locales.map((one) => (
            <button key={one} type="button" aria-pressed={one === locale} onClick={() => setLocale(one)}>{one.toUpperCase()}</button>
          ))}
        </div>
      </header>

      <main className="co-main">
        <Suspense fallback={<p className="co-quiet">{t('loading')}</p>}>
          <Routes>
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/notes/:id" element={<NotesPage />} />
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/more" element={<MorePage onSignOut={() => signOut(() => queryClient.clear())} />} />
            <Route path="*" element={<Navigate to="/notes" replace />} />
          </Routes>
        </Suspense>
      </main>

      <nav className="co-nav-phone">{tabs}</nav>
    </div>
  );
}
