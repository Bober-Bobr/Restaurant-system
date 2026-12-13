import { useEffect } from 'react';
import { PublicVInvitePage } from './PublicVInvitePage';
import { brandInviteTab } from './brandTab';
import { mountPublished } from '../publishedMount';
import { publishedPage } from '../utils/published';

// ── v-invite.uz/<slug>, as a root of its own ────────────────────────────────
// A guest opening an invitation used to download the v-invite APP first — its
// landing page, sign-in, router table and dictionary — and only then fetch the
// invitation page as a second step, with the request for the invitation's data
// waiting behind both. main.tsx now hands a recognised invitation to this
// module, which mounts the page with React alone; index.html preloads its files
// and has already asked for the data (utils/published.ts).
function PublishedInvite({ slug }: { slug: string }) {
  useEffect(() => brandInviteTab(), []);
  return <PublicVInvitePage slug={slug} />;
}

export function mount(): void {
  mountPublished(<PublishedInvite slug={publishedPage()?.slug ?? ''} />);
}
