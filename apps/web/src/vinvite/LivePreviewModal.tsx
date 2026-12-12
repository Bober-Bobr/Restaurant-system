import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { loadAllFonts } from '../utils/allFonts';
import { vinviteService } from './api';
import { InviteSiteView } from './InviteSiteView';
import { PreviewShell } from './PreviewShell';

// ── The one live invitation on the marketing site ────────────────────────────
//
// This module is the reason the landing page is cheap. Everything that can
// actually RENDER an invitation is behind this file's import, and the landing
// page reaches it through `React.lazy` — so a visitor who reads the page and
// opens nothing downloads none of it. Opening one then fetches three things, in
// parallel where they can be: this module, the invitation itself, and the single
// design it was built with (`templates/load.ts`).
//
// Nothing here may be imported by the page directly: a value import would defeat
// the split and nothing visible would break, so `landingWeight.test.ts` reads
// the page's imports and fails if one appears.

/** What a preview can be asked to open. */
export type PreviewTarget = { slug: string; name: string; emoji: string };

export default function LivePreviewModal({ target, onClose }: {
  target: PreviewTarget;
  onClose: () => void;
}) {
  const { data: site, isError, refetch } = useQuery({
    queryKey: ['vi-promo-work', target.slug],
    queryFn: () => vinviteService.getPromoWork(target.slug),
    staleTime: 60_000,
    retry: 1,
  });

  // A block invitation may be set in any of the faces the designer offers, and
  // the marketing page loads only its own two.
  useEffect(() => loadAllFonts(), []);

  return (
    <PreviewShell
      onClose={onClose}
      header={(
        <>
          <span className="vi-pv-head-emoji" aria-hidden>{target.emoji}</span>
          <span className="vi-pv-head-name">{target.name}</span>
        </>
      )}
    >
      {/* `chrome={false}`: a preview must not start the invitation's music or
          its cursor trail, and must never take a real reply. */}
      {site && <InviteSiteView site={site} chrome={false} />}
      {!site && isError && (
        <button type="button" className="vi-pv-retry" onClick={() => void refetch()} aria-label="Retry">↻</button>
      )}
    </PreviewShell>
  );
}
