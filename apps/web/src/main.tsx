import { publishedPage } from './utils/published';

// ── The entry: as small as it can be, because EVERY page downloads it ───────
// index.html has already recognised the three PUBLISHED pages — a plaque
// (v-connect.uz/<slug>), a flyer (event.v-menu.uz/<name>), an invitation
// (v-invite.uz/<slug>) — the ones opened cold on a guest's phone. Each is
// mounted by its own small module with React alone (publishedMount.tsx). Only
// anything else loads appMain.tsx: the router, React Query, the sign-in store,
// the admin stylesheet and the products. None of these costs a round trip —
// `preloadRoot` in vite.config.ts has index.html fetch the right files beside
// this one.
const published = publishedPage();
if (published?.kind === 'plaque') void import('./vconnect/PlaqueRoot').then((m) => m.mount());
else if (published?.kind === 'flyer') void import('./pages/FlyerRoot').then((m) => m.mount());
else if (published?.kind === 'invite') void import('./vinvite/PublishedInviteRoot').then((m) => m.mount());
else void import('./appMain');

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
