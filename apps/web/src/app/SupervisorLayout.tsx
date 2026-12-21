import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { TableCategoriesSlider } from '../components/TableCategoriesSlider';
import { authService } from '../services/auth.service';
import { eventService } from '../services/event.service';
import { restaurantService } from '../services/restaurant.service';
import { overdueDebtEvents } from '../utils/invoice';
import { useAuthStore } from '../store/auth.store';
import { useAdminStore } from '../store/admin.store';
import { Locale, locales, translate, type TranslationKey } from '../utils/translate';
import { getPhotoUrl } from '../utils/photoUrl';
import { PLATFORM_TITLE } from '../utils/appTitle';
import { buildAbsoluteUrl } from '../utils/subdomain';
import networkingLogoSrc from '../assets/networking-logo.png';

/**
 * The Small Banquets section's shell — supervisor.v-menu.uz/<slug>.
 *
 * It wraps the SAME pages the banquet admin app does, which is the requirement:
 * identical capabilities over separate data. So this is a shell, not a fork —
 * the pages beneath it are byte-identical to the banquet ones and every list
 * they show is confined to this section by the server, from the caller's role.
 *
 * What differs is the look, and it differs in two ways that between them avoid
 * duplicating any page:
 *
 *   1. `.svr-theme` on the root redeclares every `--adm-*` token and restates
 *      the shared primitives (see index.css) — jade on forest, squared corners,
 *      a rail down the leading edge of a card. That reaches all ~40 pages at
 *      once, exactly as `.cadm-theme` does for food service.
 *   2. This file gives the section its own chrome: a vertical rail of sections
 *      rather than the banquet app's horizontal tab bar with an overflow menu.
 *
 * The navigation is deliberately a SIDEBAR. The banquet bar had run out of room
 * — seven of its tabs live behind a "⋯" — and copying that shape would have made
 * the two apps look like the same screen with different colours, which is the
 * one thing this section was not supposed to be.
 */

const LOCALE_LABELS: Record<Locale, string> = { en: 'EN', ru: 'RU', uz: 'UZ' };

const RAIL_WIDTH = 252;

/** One drawing per page of the rail, on a 24px grid, stroked in the row's own ink. */
const RAIL_ICONS = {
  '/': 'M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4zM9 4v13.5M15 6.5V20',
  '/events': 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  '/calendar': 'M4 5h16v16H4zM4 10h16M8 2.5v4M16 2.5v4',
  '/admin/invoices': 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6',
  '/admin/notifications': 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  '/admin/menu': 'M6 2.5v7a2.5 2.5 0 0 0 5 0v-7M8.5 12v9.5M18 14V2.5c-2.5 1-4 4-4 8V14zM18 14v7.5',
  '/admin/subcategories': 'M4 4h7v7H4zM13.5 4H20v7h-6.5zM4 13.5h7V20H4zM13.5 13.5H20V20h-6.5z',
  '/admin/additional': 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v8M8 12h8',
  '/admin/arrangement': 'M7 4v16M3.5 7.5 7 4l3.5 3.5M17 20V4M13.5 16.5 17 20l3.5-3.5',
  '/admin/photos': 'M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5M15.5 9h.01',
  '/admin/table-categories': 'M3 7h18v4H3zM6 11v8M18 11v8',
  '/admin/halls': 'M4 21V6l8-3 8 3v15M2 21h20M10 21v-5h4v5M8 10h.01M12 10h.01M16 10h.01',
  '/admin/extra-services': 'm12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z',
  '/admin/settings': 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  '/devices': 'M7 2.5h10v19H7zM11 18.5h2',
};

/** The header's Tablet link — switched off until the owner asks for it back. */
const SHOW_TABLET_LINK = false;

export const SupervisorLayout = () => {
  const accessToken = useAuthStore((state) => state.accessToken);
  const username = useAuthStore((state) => state.username);
  const authRestaurantId = useAuthStore((state) => state.restaurantId);
  const logout = useAuthStore((state) => state.logout);
  const role = useAuthStore((state) => state.role);
  const { locale, setLocale } = useAdminStore();
  const t = (key: TranslationKey, params?: Record<string, string | number>) => translate(key, locale, params);
  const location = useLocation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // "View tables": the section's table packages as a slider, beside New booking.
  const [tablesOpen, setTablesOpen] = useState(false);
  const navigate = useNavigate();

  const { data: restaurants = [] } = useQuery({
    queryKey: ['restaurants'],
    queryFn: () => restaurantService.list(),
    enabled: !!accessToken,
  });

  // Overdue-debt notifications for the bell. `['events']` is this section's
  // events and nothing else — the server scopes the list by the caller's role —
  // so the badge counts small-banquet debts only, which is what a supervisor
  // can actually act on.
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
    },
  });

  if (!accessToken) return <Navigate to="/login" replace />;
  // Only a supervisor belongs on this host. Anyone else signed in is sent to the
  // root domain, which routes them to their own app.
  if (role !== 'SUPERVISOR') { window.location.href = buildAbsoluteUrl('/login'); return null; }

  // Grouped rather than flat: the rail has the vertical room the banquet tab bar
  // did not, so nothing needs an overflow menu and every page is one click away.
  const navGroups: { label: string; items: { to: keyof typeof RAIL_ICONS; label: string }[] }[] = [
    {
      label: t('nav_group_bookings'),
      items: [
        // The map is home; the events list sits right under it.
        { to: '/', label: t('floor_map') },
        { to: '/events', label: t('events') },
        { to: '/calendar', label: t('calendar') },
        { to: '/admin/invoices', label: t('invoices') },
        { to: '/admin/notifications', label: t('notifications') },
      ],
    },
    {
      label: t('nav_group_menu'),
      items: [
        { to: '/admin/menu', label: t('menu') },
        { to: '/admin/subcategories', label: t('subcategories') },
        { to: '/admin/additional', label: t('additional') },
        { to: '/admin/arrangement', label: t('arrangement') },
        { to: '/admin/photos', label: t('photos') },
      ],
    },
    {
      label: t('nav_group_venue'),
      items: [
        { to: '/admin/table-categories', label: t('tables') },
        { to: '/admin/halls', label: t('halls') },
        { to: '/admin/extra-services', label: t('extra_services') },
      ],
    },
    {
      label: t('nav_group_system'),
      items: [
        { to: '/admin/settings', label: t('settings') },
        { to: '/devices', label: t('devices') },
      ],
    },
  ];

  const isActive = (path: string) => (path === '/' ? location.pathname === '/' : location.pathname.startsWith(path));

  // Styled by the `svr-nav-*` rules at the foot of this file, not by the shared
  // `.adm-nav-item`: that one draws an underline made for a horizontal tab bar,
  // which here cut through the middle of the row.
  const rail = (onNavigate?: () => void) => (
    <>
      {navGroups.map((group) => (
        <div key={group.label} className="svr-nav-group">
          <p className="svr-nav-caption">{group.label}</p>
          {group.items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              className={`svr-nav-link${isActive(item.to) ? ' is-active' : ''}`}
              aria-current={isActive(item.to) ? 'page' : undefined}
            >
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d={RAIL_ICONS[item.to]} />
              </svg>
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
      ))}
    </>
  );

  return (
    <div className="adm-bg svr-theme" style={{ minHeight: '100vh' }}>
      {/* Masthead. Kept sticky like the banquet one, but it carries only the
          identity and the session controls — the sections live in the rail. */}
      <header className="adm-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 20px' }}>
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="svr-nav-toggle"
            aria-label={t('more')}
            style={{
              display: 'none', background: 'transparent',
              border: '1px solid var(--adm-line)', borderRadius: 3,
              padding: 8, color: 'var(--adm-text)', cursor: 'pointer',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {mobileNavOpen
                ? (<><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>)
                : (<><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="18" x2="21" y2="18" /></>)}
            </svg>
          </button>

          <img
            src={restaurantLogoSrc ?? networkingLogoSrc}
            alt={restaurantName ?? 'Logo'}
            style={{ height: 36, width: 'auto', objectFit: 'contain', flexShrink: 0 }}
          />
          {/* Clips rather than spills: on a phone the header also carries the
              booking button, and the section badge used to slide under it. */}
          <div style={{ minWidth: 0, overflow: 'hidden' }}>
            <p style={{
              margin: 0, fontSize: 13, fontWeight: 800, color: 'var(--adm-title)',
              textTransform: 'uppercase', letterSpacing: '0.08em',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {restaurantName ?? PLATFORM_TITLE}
            </p>
            <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(var(--adm-text-rgb), calc(0.5 + var(--lx-boost, 0)))', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
              {username}
              <span className="adm-badge" style={{
                background: 'rgba(var(--adm-accent-rgb),0.14)',
                color: 'var(--adm-accent)',
                border: '1px solid rgba(var(--adm-accent-rgb),0.32)',
              }}>
                {t('section_small_banquets')}
              </span>
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            {/* Yellow on purpose: it must not read as a second "New booking".
                It opens the table packages, and the slider's own footer carries
                New booking, so looking leads straight on to booking. */}
            <button
              type="button"
              className="svr-tables"
              onClick={() => setTablesOpen(true)}
              aria-haspopup="dialog"
              aria-label={t('tcs_view_tables')}
              title={t('tcs_view_tables')}
            >
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="7" width="18" height="5" rx="1" />
                <line x1="6" y1="12" x2="6" y2="19" />
                <line x1="18" y1="12" x2="18" y2="19" />
              </svg>
              <span className="svr-tables-label">{t('tcs_view_tables')}</span>
            </button>
            {/* Taking a booking is what this section is FOR, so it is in the
                header on every page, beside the tablet — not a button on the
                floor map's own toolbar, where it read as one tool among four.
                It opens the booking wizard, a page of its own. */}
            <Link
              to="/book"
              className="svr-book"
              aria-current={isActive('/book') ? 'page' : undefined}
              title={t('bw_new_booking')}
              style={{
                padding: '7px 14px', borderRadius: 3, fontSize: 13, fontWeight: 700,
                textDecoration: 'none', color: 'var(--adm-accent-ink)',
                background: 'var(--adm-accent)',
                boxShadow: '0 0 0 2px rgba(var(--adm-accent-rgb),0.25)',
                display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
              }}
            >
              <span aria-hidden="true" style={{ fontSize: 16, lineHeight: 1 }}>+</span>
              <span className="svr-book-label">{t('bw_new_booking')}</span>
            </Link>
            {/* Hidden FOR NOW at the owner's request — the route itself and the
                banquet "Menu" hand-over still reach the kiosk. Flip the flag to
                bring the link back. */}
            {SHOW_TABLET_LINK && (
            <Link
              to={`/tablet?restaurantId=${tabletRestaurantId}`}
              style={{
                padding: '7px 14px', borderRadius: 3, fontSize: 13, fontWeight: 700,
                textDecoration: 'none', color: 'var(--adm-accent-ink)',
                background: 'var(--adm-accent)',
                display: 'inline-flex', alignItems: 'center', gap: 6,
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="14" rx="2" />
                <line x1="8" y1="20" x2="16" y2="20" />
                <line x1="12" y1="18" x2="12" y2="20" />
              </svg>
              {t('tablet')}
            </Link>
            )}

            {/* Overdue small-banquet debts only — see the query above. */}
            <Link
              to="/admin/notifications"
              aria-label={t('notifications')}
              title={t('notifications')}
              style={{
                position: 'relative',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 34, height: 34, borderRadius: 3,
                color: isActive('/admin/notifications') ? 'var(--adm-accent)' : 'rgba(var(--adm-text-rgb),0.7)',
                background: 'rgba(var(--adm-surface-rgb),0.7)',
                border: '1px solid var(--adm-line)',
                textDecoration: 'none',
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

            <div className="svr-locale" style={{ display: 'flex', gap: 4 }}>
              {locales.map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  style={{
                    padding: '5px 9px', borderRadius: 3,
                    border: `1px solid ${locale === loc ? 'rgba(var(--adm-accent-rgb),0.5)' : 'var(--adm-line)'}`,
                    background: locale === loc ? 'rgba(var(--adm-accent-rgb),0.14)' : 'transparent',
                    color: locale === loc ? 'var(--adm-title)' : 'rgba(var(--adm-text-rgb),0.82)',
                    fontWeight: locale === loc ? 800 : 600,
                    cursor: 'pointer', fontSize: 13, letterSpacing: '0.06em',
                  }}
                >
                  {LOCALE_LABELS[loc]}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="adm-btn-danger svr-logout"
              onClick={() => logoutMutation.mutate()}
              disabled={logoutMutation.isPending}
            >
              {logoutMutation.isPending ? t('logging_out') : t('logout')}
            </button>
          </div>
        </div>
      </header>

      <div style={{ display: 'flex', alignItems: 'flex-start' }}>
        {/* The rail. `position: sticky` works here because `.adm-bg` clips on the
            X axis only — making it a scroll container would pin this to the
            bottom of the page instead of the viewport. */}
        <nav
          className="svr-rail"
          style={{
            width: RAIL_WIDTH, flexShrink: 0,
            position: 'sticky', top: 68, alignSelf: 'flex-start',
            maxHeight: 'calc(100vh - 68px)', overflowY: 'auto',
            padding: '16px 12px 24px',
            borderRight: '1px solid var(--adm-line)',
          }}
        >
          {rail()}
        </nav>

        {/* Keyed on the path so the entrance animation replays on navigation —
            without the key the element persists and it would run once. */}
        <main key={location.pathname} className="adm-page-in" style={{ flex: 1, minWidth: 0, position: 'relative', zIndex: 1 }}>
          <Outlet />
        </main>
      </div>

      <TableCategoriesSlider
        open={tablesOpen}
        onClose={() => setTablesOpen(false)}
        onNewBooking={() => { setTablesOpen(false); navigate('/book'); }}
        t={t}
        locale={locale}
      />

      {/* Mobile: the same rail in a drawer. */}
      {mobileNavOpen && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 29, background: 'rgba(var(--lx-k, 0,0,0), 0.55)' }}
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute', top: 0, left: 0,
              width: 264, maxWidth: '85vw', height: '100%',
              background: 'rgba(var(--adm-bg-rgb),0.98)',
              backdropFilter: 'blur(18px)',
              WebkitBackdropFilter: 'blur(18px)',
              borderRight: '1px solid var(--adm-line)',
              padding: '88px 12px 24px',
              overflowY: 'auto',
            }}
          >
            {rail(() => setMobileNavOpen(false))}
            <button
              type="button"
              className="adm-btn-danger"
              onClick={() => { setMobileNavOpen(false); logoutMutation.mutate(); }}
              disabled={logoutMutation.isPending}
              style={{ width: '100%', marginTop: 8, padding: '10px 14px' }}
            >
              {logoutMutation.isPending ? t('logging_out') : t('logout')}
            </button>
          </div>
        </div>
      )}

      <style>{`
        /* The rail is read at arm's length on every page, so its rows are full
           ink at body size; the open page is a filled row, not a tint. */
        .svr-nav-group + .svr-nav-group { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--adm-line); }
        .svr-nav-caption {
          margin: 0 0 6px 12px; font-size: 12px; font-weight: 800; line-height: 1.3;
          letter-spacing: 0.08em; text-transform: uppercase; color: var(--adm-accent);
        }
        .svr-nav-link {
          display: flex; align-items: center; gap: 11px;
          min-height: 38px; padding: 6px 12px; margin-bottom: 2px; border-radius: 6px;
          font-size: 15px; font-weight: 600; line-height: 1.25;
          color: var(--adm-text); text-decoration: none;
          transition: background 0.16s, color 0.16s;
        }
        .svr-nav-link svg { flex-shrink: 0; color: var(--adm-accent); }
        .svr-nav-link:hover { background: rgba(var(--adm-accent-rgb), 0.1); }
        .svr-nav-link:focus-visible { outline: 2px solid var(--adm-accent); outline-offset: 1px; }
        .svr-nav-link.is-active { background: var(--adm-accent); color: var(--adm-accent-ink); font-weight: 700; }
        .svr-nav-link.is-active svg { color: inherit; }
        /* A short laptop screen: closer rows, same type. */
        @media (min-width: 1001px) and (max-height: 860px) {
          .svr-nav-link { min-height: 33px; padding-top: 4px; padding-bottom: 4px; margin-bottom: 1px; }
          .svr-nav-group + .svr-nav-group { margin-top: 9px; padding-top: 9px; }
          .svr-nav-caption { margin-bottom: 3px; }
        }
        @media (max-width: 1000px) {
          .svr-nav-link { min-height: 44px; font-size: 16px; }
          .svr-rail { display: none !important; }
          .svr-nav-toggle { display: inline-flex !important; align-items: center; justify-content: center; }
          .svr-locale, .svr-logout { display: none !important; }
        }
        /* On a phone the header carries a logo, the name, three buttons and
           the bell; the booking button keeps its "+" and loses its words. */
        .svr-tables {
          display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
          padding: 7px 14px; border-radius: 3px; border: 0; cursor: pointer;
          font-size: 13px; font-weight: 800;
          background: #facc15; color: #1f1600;
          box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.3);
        }
        .svr-tables:hover { background: #fde047; }
        .svr-tables:focus-visible { outline: 2px solid #1f1600; outline-offset: 2px; }
        @media (max-width: 520px) {
          .svr-book-label, .svr-tables-label { display: none; }
          .svr-tables { padding: 8px 10px; }
        }
      `}</style>
    </div>
  );
};
