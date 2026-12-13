import { useEffect } from 'react';
import { PublicVInvitePage } from './PublicVInvitePage';
import { brandInviteTab } from './brandTab';
import { publishedPage } from '../utils/published';

// ── v-invite.uz/<slug>, as a root of its own ────────────────────────────────
// A guest opening an invitation used to download the v-invite APP first — its
// landing page, sign-in, router table and dictionary — and only then fetch the
// invitation page as a second step, with the request for the invitation's data
// waiting behind both. main.tsx now picks this root when index.html has
// recognised an invitation, index.html preloads its files, and the data is
// already on its way (utils/published.ts).
export default function PublishedInviteRoot() {
  const page = publishedPage();
  useEffect(() => brandInviteTab(), []);
  return <PublicVInvitePage slug={page?.slug ?? ''} />;
}
