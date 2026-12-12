import { Suspense, lazy } from 'react';
import { getInviteSiteSlug } from '../utils/subdomain';
import { VInviteApp } from './VInviteApp';

// Everything on v-invite.uz, as one root. `main.tsx` picks between this and
// `app/App` from the hostname, so neither product downloads the other: the
// marketing page used to arrive inside the banquet admin app, ~300 kB gzipped
// of pages no visitor to v-invite.uz can open.
const PublicVInvitePage = lazy(() => import('./PublicVInvitePage').then((m) => ({ default: m.PublicVInvitePage })));

export default function InviteRoot() {
  // <name>.v-invite.uz → a published invitation; the root host → the app.
  const slug = getInviteSiteSlug();
  if (slug) return <Suspense fallback={null}><PublicVInvitePage slug={slug} /></Suspense>;
  return <VInviteApp />;
}
