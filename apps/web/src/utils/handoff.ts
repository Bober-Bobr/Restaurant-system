import { useAuthStore, type AdminRole } from '../store/auth.store';

/**
 * Take over the session the login page handed across in the address.
 *
 * Signing in happens at v-menu.uz/login, and each app lives on a host of its
 * own with its own storage, so the tokens travel once in the query. They are
 * stored and then taken out of the address bar at once.
 */
export function consumeHandoff(): void {
  const params = new URLSearchParams(window.location.search);
  const at = params.get('_at');
  const rt = params.get('_rt');
  const u = params.get('_u');
  const r = params.get('_r') as AdminRole | null;
  if (!at || !rt || !u || !r) return;
  const exp = Number(params.get('_exp') || '0');
  useAuthStore.getState().setAuth(at, rt, u, exp || 15 * 60 * 1000, r, params.get('_rid') || null, params.get('_rn') || null);
  window.history.replaceState({}, '', window.location.pathname);
}
