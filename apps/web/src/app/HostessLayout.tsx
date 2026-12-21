import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import networkingLogoSrc from '../assets/networking-logo.png';
import { TableCategoriesSlider } from '../components/TableCategoriesSlider';
import { authService } from '../services/auth.service';
import { restaurantService } from '../services/restaurant.service';
import { useAdminStore } from '../store/admin.store';
import { useAuthStore } from '../store/auth.store';
import { PLATFORM_TITLE } from '../utils/appTitle';
import { getPhotoUrl } from '../utils/photoUrl';
import { buildAbsoluteUrl } from '../utils/subdomain';
import { Locale, locales, translate, type TranslationKey } from '../utils/translate';

/**
 * The hostess's shell — hostess.v-menu.uz/<slug>.
 *
 * One page, the calendar, and the two things she does from it: look at the
 * tables and take a booking. So there is no menu at all; the two actions are a
 * row of their own, large enough for a thumb, on a phone as on a tablet at the
 * door. The look is the section's (`svr-theme`), as in SupervisorLayout.
 */

const LOCALE_LABELS: Record<Locale, string> = { en: 'EN', ru: 'RU', uz: 'UZ' };

export const HostessLayout = () => {
  const accessToken = useAuthStore((s) => s.accessToken);
  const username = useAuthStore((s) => s.username);
  const role = useAuthStore((s) => s.role);
  const logout = useAuthStore((s) => s.logout);
  const { locale, setLocale } = useAdminStore();
  const t = (key: TranslationKey, params?: Record<string, string | number>) => translate(key, locale, params);
  const navigate = useNavigate();
  const location = useLocation();
  const [tablesOpen, setTablesOpen] = useState(false);
  // What the booking wizard says it saved, on the way back here.
  const flash = (location.state as { flash?: string } | null)?.flash ?? null;

  const { data: restaurants = [] } = useQuery({
    queryKey: ['restaurants'],
    queryFn: () => restaurantService.list(),
    enabled: !!accessToken,
  });
  const restaurant = restaurants[0];
  const logo = getPhotoUrl(restaurant?.logoUrl ?? restaurant?.company?.logoUrl ?? null) ?? networkingLogoSrc;

  const logoutMutation = useMutation({
    mutationFn: () => authService.logout(),
    onSettled: () => {
      logout();
      window.location.href = buildAbsoluteUrl('/login');
    },
  });

  if (!accessToken) return <Navigate to="/login" replace />;
  if (role !== 'HOSTESS') { window.location.href = buildAbsoluteUrl('/login'); return null; }

  return (
    <div className="adm-bg svr-theme" style={{ minHeight: '100vh' }}>
      <header className="adm-topbar">
        <div className="hs-bar">
          <img src={logo} alt={restaurant?.name ?? 'Logo'} className="hs-logo" />
          <div className="hs-id">
            <p className="hs-name">{restaurant?.name ?? PLATFORM_TITLE}</p>
            <p className="hs-user">{username} <span className="adm-badge">{t('hostess_role')}</span></p>
          </div>
          <div className="hs-tools">
            {locales.map((loc) => (
              <button key={loc} type="button" className={`hs-lang${locale === loc ? ' is-on' : ''}`}
                aria-pressed={locale === loc} onClick={() => setLocale(loc)}>
                {LOCALE_LABELS[loc]}
              </button>
            ))}
            <button type="button" className="adm-btn-danger hs-out" disabled={logoutMutation.isPending} onClick={() => logoutMutation.mutate()}>
              {logoutMutation.isPending ? t('logging_out') : t('logout')}
            </button>
          </div>
          <div className="hs-acts">
            <button type="button" className="hs-act is-tables" aria-haspopup="dialog" onClick={() => setTablesOpen(true)}>
              {t('tcs_view_tables')}
            </button>
            <Link to="/book" className="hs-act is-book"><span aria-hidden="true">+</span> {t('bw_new_booking')}</Link>
          </div>
        </div>
      </header>

      {flash && <p className="hs-flash" role="status">{flash}</p>}
      <main className="adm-page-in" style={{ position: 'relative', zIndex: 1 }}>
        <Outlet />
      </main>

      <TableCategoriesSlider
        open={tablesOpen}
        onClose={() => setTablesOpen(false)}
        onNewBooking={() => { setTablesOpen(false); navigate('/book'); }}
        t={t}
        locale={locale}
      />
      <style>{HS_CSS}</style>
    </div>
  );
};

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const HS_CSS = `
  .hs-bar { display: flex; align-items: center; gap: 10px 14px; flex-wrap: wrap; max-width: 1280px; margin: 0 auto; padding: 12px 20px; }
  .hs-logo { height: 40px; width: auto; max-width: 110px; object-fit: contain; flex-shrink: 0; }
  .hs-id { min-width: 0; flex: 1 1 120px; }
  .hs-name { margin: 0; font-size: 14px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: var(--adm-title);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hs-user { margin: 2px 0 0; font-size: 12px; color: rgba(var(--adm-text-rgb), 0.75); display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .hs-user .adm-badge { background: rgba(var(--adm-accent-rgb), 0.12); color: var(--adm-accent); border: 1px solid rgba(var(--adm-accent-rgb), 0.3); }
  .hs-acts { display: flex; gap: 10px; }
  .hs-act { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px; padding: 8px 18px; box-sizing: border-box;
    border: 0; border-radius: 8px; cursor: pointer; font: inherit; font-size: 15px; font-weight: 800; text-decoration: none; text-align: center; }
  .hs-act.is-tables { background: #facc15; color: #1f1600; }
  .hs-act.is-book { background: var(--adm-accent); color: var(--adm-accent-ink); }
  .hs-act:focus-visible, .hs-lang:focus-visible { outline: 2px solid var(--adm-text); outline-offset: 2px; }
  .hs-tools { display: flex; gap: 6px; align-items: center; }
  .hs-lang { min-width: 44px; min-height: 44px; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 600;
    background: transparent; color: rgba(var(--adm-text-rgb), 0.75); border: 1px solid var(--adm-line); }
  .hs-lang.is-on { font-weight: 800; color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.12); border-color: rgba(var(--adm-accent-rgb), 0.5); }
  .hs-out { min-height: 44px; }
  .hs-flash { position: relative; z-index: 1; max-width: 1240px; margin: 16px auto 0; padding: 12px 16px; box-sizing: border-box; border-radius: 8px; font-weight: 700;
    color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.1); border: 1px solid rgba(var(--adm-accent-rgb), 0.35); }
  @media (max-width: 1000px) {
    .hs-acts { flex: 1 1 100%; }
    .hs-act { flex: 1 1 0; min-height: 50px; padding: 8px 10px; }
  }
  @media (max-width: 560px) {
    .hs-bar { padding: 10px 14px; }
    .hs-tools { flex: 1 1 100%; }
    .hs-out { margin-left: auto; }
    .hs-flash { margin: 12px 14px 0; }
  }
`;
