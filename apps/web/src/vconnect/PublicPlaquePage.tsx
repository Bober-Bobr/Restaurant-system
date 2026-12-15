import { useEffect } from 'react';
import { publicNfcPlaqueService } from '../services/publicNfcPlaque.service';
import { BlockList, VConnectCredit, findVcBlock, readableText, type RenderCtx } from '../blocks/BlockRenderer';
import { ParticleField } from '../blocks/ParticleField';
import { loadPageFonts } from '../blocks/fonts';
import { PUBLIC_RU } from '../blocks/publicStrings';
import { FingerTrail, type TrailTemplate } from '../components/FingerTrail';
import { MusicPlayer } from '../components/MusicPlayer';
import { getPhotoUrl, thumbUrl } from '../utils/photoUrl';
import { usePublishedData } from '../utils/usePublishedData';
import { useFlyerContact } from '../hooks/useFlyerContact';
import type { ParticleKind } from '../blocks/ParticleField';
import type { NfcPlaque } from '../services/nfcPlaque.service';

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec((hex || '').trim());
  if (!m) return `rgba(200,169,122,${alpha})`;
  return `rgba(${parseInt(m[1]!, 16)},${parseInt(m[2]!, 16)},${parseInt(m[3]!, 16)},${alpha})`;
}

const VC_SCREEN: React.CSSProperties = {
  display: 'grid', placeItems: 'center', minHeight: '100vh',
  background: '#0a0908', color: '#efe4d2', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
};
const VC_MUTED: React.CSSProperties = { color: 'rgba(239, 228, 210, 0.55)' };

/** The page's width in device pixels, for a background drawn across it. */
export function pageWidth(): number {
  if (typeof window === 'undefined') return 1024;
  return Math.round((window.innerWidth || 420) * Math.min(window.devicePixelRatio || 1, 2));
}

// ── v-connect.uz/<slug> — the page behind an NFC tag ─────────────────────────
// Renders the plaque's saved block layout with the shared renderer, exactly as
// the flyer public page does. Unpublished or unknown slugs show a neutral
// "not found" card rather than leaking whether the slug exists.
//
// This is the page a cold phone opens after tapping a tag, so it is built to be
// small: its own root (PlaqueRoot.tsx — not the v-menu app it used to arrive
// inside), the data request started by index.html, only the fonts its blocks
// name, resized photos, and no endless effects on a weak phone.
export const PublicPlaquePage = ({ slug }: { slug: string }) => {
  const { data: plaque, isLoading, isError } = usePublishedData<NfcPlaque>('plaque', slug, () => publicNfcPlaqueService.bySlug(slug));
  useEffect(() => { if (plaque) loadPageFonts(plaque.blocks ?? []); }, [plaque]);
  // The studio contacts under the credit: this plaque's own `vccontact` details,
  // else the studio-wide ones — the rule flyers and the editor's preview already
  // follow. The plaque had no fallback, so every plaque made from a built-in
  // design (which ships the block empty) showed the maker a contact card in the
  // preview that its guests never saw. Above the early returns: it is a hook.
  const contact = useFlyerContact(plaque?.blocks);

  // The two states before a plaque exists are drawn in v-connect's own black and
  // beige, inline: the page does not load vconnect.css (the builder's sheet).
  if (isLoading) {
    return (
      <main style={VC_SCREEN}>
        <span style={{ ...VC_MUTED, fontSize: 13, letterSpacing: '0.2em', textTransform: 'uppercase' }}>…</span>
      </main>
    );
  }

  if (isError || !plaque) {
    return (
      <main style={{ ...VC_SCREEN, padding: 24 }}>
        <div style={{ padding: '38px 30px', textAlign: 'center', maxWidth: 360, background: '#1c1917', border: '1px solid rgba(239,228,210,0.15)', borderRadius: 18 }}>
          <p style={{ margin: '0 0 12px', fontSize: 11, letterSpacing: '0.3em', textTransform: 'uppercase', color: '#d2b184' }}>v-connect.uz</p>
          <p style={{ ...VC_MUTED, margin: 0, fontSize: 15 }}>{PUBLIC_RU.vc_plaque_not_found}</p>
        </div>
      </main>
    );
  }

  const accent = plaque.accentColor || '#c8a97a';
  const bgColor = plaque.backgroundColor || '#faf7f0';
  // Tiled across the page at the screen's width: a resized copy, not the upload.
  const bgImage = plaque.backgroundImageUrl ? (thumbUrl(plaque.backgroundImageUrl, pageWidth()) ?? plaque.backgroundImageUrl) : null;
  const particlesImg = plaque.particlesImageUrl ? (getPhotoUrl(plaque.particlesImageUrl) ?? plaque.particlesImageUrl) : null;
  const trailImg = plaque.trailImageUrl ? (getPhotoUrl(plaque.trailImageUrl) ?? plaque.trailImageUrl) : null;
  const musicSrc = plaque.musicUrl ? (getPhotoUrl(plaque.musicUrl) ?? plaque.musicUrl) : null;

  const pageBackground = bgImage
    ? `${bgColor} url(${bgImage}) top center / contain repeat`
    : `radial-gradient(circle at 20% 0%, ${hexToRgba(accent, 0.18)} 0%, transparent 40%), radial-gradient(circle at 80% 100%, ${hexToRgba(accent, 0.14)} 0%, transparent 50%), ${bgColor}`;

  const ctx: RenderCtx = {
    accent,
    text: plaque.textColor || (bgImage ? '#f5f5f5' : readableText(bgColor)),
    textScale: plaque.textScale ?? 1,
    brandName: plaque.businessName,
  };

  const blocks = plaque.blocks ?? [];

  return (
    <main
      style={{
        minHeight: '100vh', background: pageBackground,
        fontFamily: '"Playfair Display", Georgia, serif',
        display: 'flex', justifyContent: 'center', position: 'relative',
      }}
    >
      <ParticleField
        kind={plaque.particles as ParticleKind | undefined}
        imageUrl={particlesImg}
        color={plaque.particlesColor || accent}
        fixed
      />
      <FingerTrail
        accent={plaque.trailColor || accent}
        template={(plaque.trailTemplate as TrailTemplate | undefined) ?? 'sparkle'}
        imageUrl={trailImg}
      />
      {musicSrc && <MusicPlayer src={musicSrc} accent={accent} />}

      <div style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 1 }}>
        <BlockList blocks={blocks} ctx={ctx} />
        <VConnectCredit
          label={PUBLIC_RU.website_developed_by}
          contact={contact}
          block={findVcBlock(blocks)}
          pageText={ctx.text}
          pageBg={bgColor}
          hasBgImage={!!bgImage}
          strings={{ title: PUBLIC_RU.vc_contact_title, call: PUBLIC_RU.vc_call, telegram: PUBLIC_RU.vc_telegram, instagram: PUBLIC_RU.vc_instagram }}
        />
      </div>
    </main>
  );
};
