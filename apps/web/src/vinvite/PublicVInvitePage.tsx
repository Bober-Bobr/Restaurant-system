import { useCallback } from 'react';
import type { PublicInviteSite, RsvpSubmission } from './api';
import { InviteSiteView, isFullBleed } from './InviteSiteView';
import { usePublicContacts } from '../hooks/usePublicContacts';
import { getPublic, postPublic } from '../services/publicApi';
import { usePublishedData } from '../utils/usePublishedData';

// ── Published invitation site: v-invite.uz/<slug> ─────────────────────────────
// (also usable via a host prop should wildcard subdomains become available)
//
// The rendering itself lives in InviteSiteView, shared with the promotional
// site's showcase cards. This page owns only what is specific to a guest
// arriving at a real invitation: fetching it, the RSVP bridge, and the loading
// and not-found screens.
//
// It is mounted with React alone (publishedMount.tsx) — no router, no React
// Query, no axios — so it takes its slug as a prop and talks to the API with
// fetch (services/publicApi.ts). index.html has usually asked for the
// invitation already, beside the scripts.
export const PublicVInvitePage = ({ slug }: { slug: string }) => {
  const { data: site, isLoading, isError } = usePublishedData<PublicInviteSite>(
    'invite', slug, () => getPublic<PublicInviteSite>(`/vinvite/public/${encodeURIComponent(slug)}`),
  );

  const contactFor = usePublicContacts();

  const submitRsvp = useCallback(
    (payload: RsvpSubmission) => postPublic(`/vinvite/public/${encodeURIComponent(slug)}/rsvp`, payload),
    [slug],
  );

  // Rich designs fill the viewport; the block designer's pages scroll normally.
  // The check runs before the loading branch so a rich invitation never flashes
  // the neutral loading page under its own full-bleed frame.
  if (site && isFullBleed(site)) {
    return (
      <main style={{ position: 'fixed', inset: 0 }}>
        <InviteSiteView site={site} contacts={contactFor('vinvite')} onRsvp={submitRsvp} />
      </main>
    );
  }

  if (isLoading) {
    return <main style={{ minHeight: '100vh', background: '#faf6ee', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b7280' }}>…</main>;
  }
  if (isError || !site) {
    return (
      <main style={{ minHeight: '100vh', background: '#faf6ee', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, color: '#1f2937', fontFamily: 'system-ui, sans-serif' }}>
        <span style={{ fontSize: 42 }}>💌</span>
        <p style={{ margin: 0, fontWeight: 600 }}>Invitation not found</p>
      </main>
    );
  }

  return (
    <main style={{ minHeight: '100vh' }}>
      <InviteSiteView site={site} contacts={contactFor('vinvite')} onRsvp={submitRsvp} />
    </main>
  );
};
