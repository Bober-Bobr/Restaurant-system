import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { authService } from '../services/auth.service';
import { eventService } from '../services/event.service';
import { restaurantService } from '../services/restaurant.service';
import { overdueDebtEvents } from '../utils/invoice';
import { useAuthStore } from '../store/auth.store';
import { useAdminStore } from '../store/admin.store';
import { Locale, locales, translate } from '../utils/translate';
import { getPhotoUrl } from '../utils/photoUrl';
import { PLATFORM_TITLE } from '../utils/appTitle';
import { buildAbsoluteUrl, buildSubdomainBase } from '../utils/subdomain';
import networkingLogoSrc from '../assets/networking-logo.png';

const LOCALE_LABELS: Record<Locale, string> = { en: 'EN', ru: 'RU', uz: 'UZ' };

export const AdminLayout = () => {
  const accessToken = useAuthStore((state) => state.accessToken);
  const username = useAuthStore((state) => state.username);
  const authRestaurantId = useAuthStore((state) => state.restaurantId);
  const logout = useAuthStore((state) => state.logout);
  const role = useAuthStore((state) => state.role);
  const { locale, setLocale } = useAdminStore();
  const t = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => translate(key, locale, params);
  const location = useLocation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const { data: restaurants = [] } = useQuery({
    queryKey: ['restaurants'],
    queryFn: () => restaurantService.list(),
    enabled: !!accessToken
  });

  // Overdue-debt notifications for the bell: events that started with an unpaid
  // balance whose settlement deadline has passed. Refreshed periodically so the
  // badge stays current without a manual reload.
  const { data: bellEvents = [] } = useQuery({
    queryKey: ['events'],
    queryFn: () => eventService.list(),
    enabled: !!accessToken,
    refetchInterval: 60_000,
  });
  const overdueCount = overdueDebtEvents(bellEvents).length;

  const effectiveLogoUrl = restaurants[0]?.logoUrl ?? restaurants[0]?.company?.logoUrl ?? null;
  const restaurantLogoSrc = getPhotoUrl(effectiveLogoUrl);
  const restaurantName = restaurants[0]?.name;
  const tabletRestaurantId = authRestaurantId ?? restaurants[0]?.id ?? '';

  const logoutMutation = useMutation({
    mutationFn: () => authService.logout(),
    onSettled: () => {
      logout();
      window.location.href = buildAbsoluteUrl('/login');
    }
  });

  if (!accessToken) return <Navigate to="/login" replace />;
  if (role === 'COMPANY_OWNER') { window.location.href = buildSubdomainBase('company'); return null; }
  if (role === 'OWNER') { window.location.href = buildSubdomainBase('cabinet'); return null; }

  const navItems: { to: string; label: string }[] = [
    { to: '/', label: t('events') },
    { to: '/calendar', label: t('calendar') },
    ...(role === 'ADMIN' ? [{ to: '/admin/invoices', label: t('invoices') }] : []),
    ...(role === 'ADMIN' ? [{ to: '/admin/arrangement', label: t('arrangement') }] : []),
    { to: '/admin/menu', label: t('menu') },
    ...(role === 'ADMIN' ? [{ to: '/admin/subcategories', label: t('subcategories') }] : []),
    { to: '/admin/additional', label: t('additional') },
    { to: '/admin/table-categories', label: t('tables') },
    { to: '/admin/halls', label: t('halls') },
    ...(role === 'ADMIN' ? [{ to: '/admin/extra-services', label: t('extra_services') }] : []),
    { to: '/admin/photos', label: t('photos') },
    ...(role === 'ADMIN' ? [{ to: '/admin/users', label: t('users') }] : []),
    ...(role === 'ADMIN' ? [{ to: '/admin/settings', label: t('settings') }] : []),
    { to: '/devices', label: t('devices') },
  ];

  const isActive = (path: string) => path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  // Secondary tabs tucked behind the "⋯" overflow menu to keep the bar compact.
  const OVERFLOW_PATHS = new Set(['/admin/arrangement', '/admin/subcategories', '/admin/halls', '/admin/extra-services', '/admin/users', '/admin/settings', '/devices']);
  const primaryNav = navItems.filter((i) => !OVERFLOW_PATHS.has(i.to));
  const overflowNav = navItems.filter((i) => OVERFLOW_PATHS.has(i.to));
  const overflowActive = overflowNav.some((i) => isActive(i.to));

  const navLinkStyle = (active: boolean): React.CSSProperties => ({
    padding: '7px 13px', borderRadius: 8, fontSize: 13, fontWeight: 600, letterSpacing: '0.01em',
    textDecoration: 'none',
    color: active ? 'var(--adm-accent)' : 'rgba(var(--lx-s, 226,232,240), 0.7)',
    background: active ? 'rgba(var(--adm-accent-rgb),0.12)' : 'transparent',
    border: active ? '1px solid rgba(var(--adm-accent-rgb),0.35)' : '1px solid transparent',
    transition: 'all 0.18s',
  });

  return (
    <div className="adm-bg">
      {/* Sticky, blurred, closed by a fading gold rule — see .adm-topbar. */}
      <nav className="adm-topbar">
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '14px 20px', display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>

          {/* Brand */}
          <div className="adm-slide-in-left" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img
              src={restaurantLogoSrc ?? networkingLogoSrc}
              alt={restaurantName ?? 'Logo'}
              style={{ height: 44, width: 'auto', objectFit: 'contain', flexShrink: 0 }}
            />
            <div>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--lx-f8fafc, #f8fafc)', letterSpacing: '-0.01em' }}>
                {restaurantName ?? PLATFORM_TITLE}
              </p>
              <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.55 + var(--lx-boost, 0)))', display: 'flex', alignItems: 'center', gap: 6 }}>
                {username}
                <span className="adm-badge" style={{ background: 'rgba(59,130,246,0.18)', color: 'var(--lx-60a5fa, #60a5fa)', border: '1px solid rgba(59,130,246,0.3)' }}>
                  {role}
                </span>
              </p>
            </div>
          </div>

          {/* Desktop nav */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1, flexWrap: 'wrap' }} className="adm-nav-desktop">
            {primaryNav.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={`adm-nav-item${isActive(item.to) ? ' is-active' : ''}`}
                style={{
                  padding: '7px 13px',
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 600,
                  letterSpacing: '0.01em',
                  textDecoration: 'none',
                  color: isActive(item.to) ? 'var(--adm-accent)' : 'rgba(var(--lx-s, 226,232,240), 0.7)',
                  background: isActive(item.to) ? 'rgba(var(--adm-accent-rgb),0.12)' : 'transparent',
                  border: isActive(item.to) ? '1px solid rgba(var(--adm-accent-rgb),0.35)' : '1px solid transparent',
                  transition: 'all 0.18s',
                }}
                onMouseEnter={(e) => { if (!isActive(item.to)) (e.currentTarget as HTMLElement).style.color = '#fff'; }}
                onMouseLeave={(e) => { if (!isActive(item.to)) (e.currentTarget as HTMLElement).style.color = 'rgba(var(--lx-s, 226,232,240), 0.7)'; }}
              >
                {item.label}
              </Link>
            ))}

            {/* Overflow ("⋯") menu — secondary tabs */}
            {overflowNav.length > 0 && (
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-label={t('more')}
                  title={t('more')}
                  style={{
                    ...navLinkStyle(overflowActive || moreOpen),
                    cursor: 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
                  </svg>
                  {t('more')}
                </button>

                {moreOpen && (
                  <>
                    <div onClick={() => setMoreOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                    <div
                      className="scale-in"
                      style={{
                        position: 'absolute', top: '100%', left: 0, marginTop: 6, zIndex: 41,
                        minWidth: 200,
                        background: 'rgba(var(--adm-bg-rgb),0.98)',
                        border: '1px solid rgba(var(--lx-w, 255,255,255), 0.1)',
                        borderRadius: 12,
                        boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
                        padding: 6,
                        display: 'flex', flexDirection: 'column', gap: 2,
                      }}
                    >
                      {overflowNav.map((item) => (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={() => setMoreOpen(false)}
                          style={{ ...navLinkStyle(isActive(item.to)), padding: '9px 12px' }}
                        >
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            <Link
              to={`/tablet?restaurantId=${tabletRestaurantId}`}
              style={{
                marginLeft: 4,
                padding: '7px 14px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 700,
                textDecoration: 'none',
                color: 'var(--adm-accent)',
                background: 'rgba(var(--adm-accent-rgb),0.1)',
                border: '1px solid rgba(var(--adm-accent-rgb),0.4)',
                transition: 'all 0.18s',
                display: 'inline-flex', alignItems: 'center', gap: 6,
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'rgba(var(--adm-accent-rgb),0.2)'; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'rgba(var(--adm-accent-rgb),0.1)'; }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="14" rx="2" />
                <line x1="8" y1="20" x2="16" y2="20" />
                <line x1="12" y1="18" x2="12" y2="20" />
              </svg>
              {t('tablet')}
            </Link>
          </div>

          {/* Right side: notifications bell + locale + logout */}
          <div className="adm-slide-in-right adm-nav-right" style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            {/* Notifications bell — badge counts overdue unpaid debts */}
            <Link
              to="/admin/notifications"
              aria-label={t('notifications')}
              title={t('notifications')}
              style={{
                position: 'relative',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 36, height: 36, borderRadius: 10,
                color: isActive('/admin/notifications') ? 'var(--adm-accent)' : 'rgba(var(--lx-s, 226,232,240), 0.75)',
                background: isActive('/admin/notifications') ? 'rgba(var(--adm-accent-rgb),0.12)' : 'rgba(var(--lx-w, 255,255,255), 0.04)',
                border: `1px solid ${isActive('/admin/notifications') ? 'rgba(var(--adm-accent-rgb),0.35)' : 'rgba(var(--lx-w, 255,255,255), 0.1)'}`,
                textDecoration: 'none',
                transition: 'all 0.18s',
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {overdueCount > 0 && (
                <span style={{
                  position: 'absolute', top: -5, right: -5,
                  minWidth: 17, height: 17, padding: '0 4px', borderRadius: 999,
                  background: '#dc2626', color: '#fff',
                  fontSize: 10, fontWeight: 800, lineHeight: '17px', textAlign: 'center',
                  border: '2px solid rgba(var(--adm-bg-rgb),0.9)', boxSizing: 'content-box',
                }}>
                  {overdueCount > 99 ? '99+' : overdueCount}
                </span>
              )}
            </Link>
            <div className="adm-nav-locale" style={{ display: 'flex', gap: 4 }}>
              {locales.map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  style={{
                    padding: '5px 10px',
                    border: '1px solid',
                    borderColor: locale === loc ? 'rgba(var(--adm-accent-rgb),0.5)' : 'rgba(var(--lx-w, 255,255,255), 0.1)',
                    borderRadius: 6,
                    background: locale === loc ? 'rgba(var(--adm-accent-rgb),0.15)' : 'transparent',
                    color: locale === loc ? 'var(--adm-accent)' : 'rgba(var(--lx-s, 226,232,240), 0.6)',
                    fontWeight: locale === loc ? 700 : 500,
                    cursor: 'pointer',
                    fontSize: 11,
                    letterSpacing: '0.06em',
                    transition: 'all 0.18s',
                  }}
                >
                  {LOCALE_LABELS[loc]}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="adm-btn-danger adm-nav-logout"
              onClick={() => logoutMutation.mutate()}
              disabled={logoutMutation.isPending}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              {logoutMutation.isPending ? t('logging_out') : t('logout')}
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="adm-nav-mobile-toggle"
              style={{
                display: 'none',
                background: 'transparent',
                border: '1px solid rgba(var(--lx-w, 255,255,255), 0.12)',
                borderRadius: 8,
                padding: 8,
                color: 'var(--lx-e2e8f0, #e2e8f0)',
                cursor: 'pointer',
              }}
              aria-label="Toggle menu"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {mobileNavOpen ? (<><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>) : (<><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="18" x2="21" y2="18" /></>)}
              </svg>
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile nav drawer */}
      {mobileNavOpen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 29,
          background: 'rgba(var(--lx-k, 0,0,0), 0.5)',
        }} onClick={() => setMobileNavOpen(false)}>
          <div
            style={{
              position: 'absolute', top: 0, right: 0,
              width: 280, maxWidth: '85vw', height: '100%',
              background: 'rgba(var(--adm-bg-rgb),0.97)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              borderLeft: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)',
              padding: '72px 16px 24px',
              display: 'flex', flexDirection: 'column', gap: 4,
              boxShadow: '-8px 0 32px rgba(0,0,0,0.4)',
              overflowY: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {[...primaryNav, ...overflowNav].map((item, idx) => (
              <div key={item.to}>
                {idx === primaryNav.length && (
                  <p style={{ margin: '10px 16px 4px', fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(var(--lx-s, 226,232,240), calc(0.35 + var(--lx-boost, 0)))' }}>
                    {t('more')}
                  </p>
                )}
                <Link
                  to={item.to}
                  onClick={() => setMobileNavOpen(false)}
                  style={{
                    display: 'block',
                    padding: '11px 16px',
                    borderRadius: 10,
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: 'none',
                    color: isActive(item.to) ? 'var(--adm-accent)' : 'rgba(var(--lx-s, 226,232,240), 0.85)',
                    background: isActive(item.to) ? 'rgba(var(--adm-accent-rgb),0.12)' : 'transparent',
                    border: isActive(item.to) ? '1px solid rgba(var(--adm-accent-rgb),0.35)' : '1px solid transparent',
                    transition: 'all 0.15s',
                  }}
                >
                  {item.label}
                </Link>
              </div>
            ))}
            <Link
              to={`/tablet?restaurantId=${tabletRestaurantId}`}
              onClick={() => setMobileNavOpen(false)}
              style={{
                marginTop: 8,
                padding: '11px 16px',
                borderRadius: 10,
                fontSize: 14,
                fontWeight: 700,
                textDecoration: 'none',
                color: 'var(--adm-accent)',
                background: 'rgba(var(--adm-accent-rgb),0.1)',
                border: '1px solid rgba(var(--adm-accent-rgb),0.4)',
                display: 'flex', alignItems: 'center', gap: 8,
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="14" rx="2" />
                <line x1="8" y1="20" x2="16" y2="20" />
                <line x1="12" y1="18" x2="12" y2="20" />
              </svg>
              {t('tablet')}
            </Link>

            <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 16, borderTop: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)' }}>
              <div style={{ display: 'flex', gap: 6 }}>
                {locales.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => setLocale(loc)}
                    style={{
                      flex: 1,
                      padding: '7px 10px',
                      border: '1px solid',
                      borderColor: locale === loc ? 'rgba(var(--adm-accent-rgb),0.5)' : 'rgba(var(--lx-w, 255,255,255), 0.1)',
                      borderRadius: 8,
                      background: locale === loc ? 'rgba(var(--adm-accent-rgb),0.15)' : 'transparent',
                      color: locale === loc ? 'var(--adm-accent)' : 'rgba(var(--lx-s, 226,232,240), 0.6)',
                      fontWeight: locale === loc ? 700 : 500,
                      cursor: 'pointer',
                      fontSize: 12,
                      letterSpacing: '0.06em',
                    }}
                  >
                    {LOCALE_LABELS[loc]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="adm-btn-danger"
                onClick={() => { setMobileNavOpen(false); logoutMutation.mutate(); }}
                disabled={logoutMutation.isPending}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '10px 14px' }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                {logoutMutation.isPending ? t('logging_out') : t('logout')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keyed on the path so React remounts the wrapper on every navigation and
          the entrance animation replays. Without the key the element persists
          across routes and the animation would run once, on first load only. */}
      <div key={location.pathname} className="adm-page-in" style={{ position: 'relative', zIndex: 1 }}>
        <Outlet />
      </div>

      <style>{`
        @media (max-width: 900px) {
          .adm-nav-desktop { display: none !important; }
          .adm-nav-mobile-toggle { display: inline-flex !important; align-items: center; justify-content: center; }
          .adm-nav-locale, .adm-nav-logout { display: none !important; }
          .adm-nav-right { gap: 0 !important; }
        }
      `}</style>
    </div>
  );
};
