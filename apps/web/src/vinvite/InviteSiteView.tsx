import { useEffect, useState } from 'react';
import { getPhotoUrl, thumbUrl } from '../utils/photoUrl';
import { loadPageFonts } from '../blocks/fonts';
import { FingerTrail, type TrailTemplate } from '../components/FingerTrail';
import { MusicPlayer } from '../components/MusicPlayer';
import { BlockList, readableText, type RenderCtx } from '../blocks/BlockRenderer';
import { ParticleField } from '../blocks/ParticleField';
import { isShippedTemplate, loadTemplate } from './templates/load';
import { readRichDesign } from './templates/richDesign';
import type { RichDesignData, TemplateDefinition } from './templates/types';
import { RichRenderer } from './templates/RichRenderer';
import { resolveAssetUrls } from './templates/utils';
import type { PublicInviteSite, RsvpSubmission } from './api';

// ── One published invitation, rendered ───────────────────────────────────────
// A saved invitation is one of two things, and callers should not have to care
// which: a RICH design (a first-party template driven by `theme.templateId` +
// config, hosted in a sandboxed iframe) or a BLOCK design (the shared block
// designer, rendered inline). This is the single place that dispatches.
//
// Used both by the published page at v-invite.uz/<slug> and by the promotional
// site's preview, which is why the guest-facing chrome — music, cursor trail,
// falling particles — is optional.

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!m) return `rgba(37,99,235,${alpha})`;
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * True when the invitation is a rich design whose template we still ship — the
 * case that fills the viewport rather than scrolling as a normal page. An id
 * that no longer resolves falls back to the block renderer, so callers must ask
 * this rather than testing `theme.templateId` themselves.
 */
export function isFullBleed(site: PublicInviteSite): boolean {
  const rich = readRichDesign(site.theme);
  return !!(rich && isShippedTemplate(rich.templateId));
}

/** A rich invitation: fetches its one design, then hands over to the frame. */
function RichSite({ rich, contacts, onRsvp }: {
  rich: RichDesignData;
  contacts?: { phone: string; telegram: string; instagram: string };
  onRsvp?: (payload: RsvpSubmission) => Promise<void>;
}) {
  const [template, setTemplate] = useState<TemplateDefinition | null>(null);
  const [failed, setFailed] = useState(false);
  const { templateId } = rich;

  useEffect(() => {
    let live = true;
    setFailed(false);
    // Asked twice before giving up: a guest on mobile data loses a request now
    // and then, and the first page of somebody's wedding is the wrong place to
    // find out.
    loadTemplate(templateId).catch(() => loadTemplate(templateId)).then(
      (tpl) => { if (live) setTemplate(tpl); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [templateId]);

  if (template?.id === templateId) {
    return (
      <RichRenderer
        html={template.html}
        config={resolveAssetUrls(template, rich.config)}
        languages={rich.languages}
        contacts={contacts}
        // No handler means no bridge back to the server, so a preview simply
        // never persists a reply — the template's own timeout thanks the guest
        // and nothing is stored.
        onRsvp={onRsvp}
      />
    );
  }

  // The frame's own ground while it arrives, so nothing flashes when it does.
  return (
    <div style={{ width: '100%', height: '100%', minHeight: '100%', background: '#f6f0e4', display: 'grid', placeItems: 'center' }}>
      {failed && (
        <button
          type="button" onClick={() => window.location.reload()} aria-label="Reload"
          style={{ width: 56, height: 56, borderRadius: '50%', border: '1px solid #c9b98f', background: 'transparent', color: '#6b5a2e', fontSize: 24, cursor: 'pointer' }}
        >
          ↻
        </button>
      )}
    </div>
  );
}

export function InviteSiteView({ site, contacts, onRsvp, chrome = true }: {
  site: PublicInviteSite;
  contacts?: { phone: string; telegram: string; instagram: string };
  /** Omitted in previews: a showcase card must not take real replies. */
  onRsvp?: (payload: RsvpSubmission) => Promise<void>;
  /** Music player, finger trail and particle overlay. */
  chrome?: boolean;
}) {
  const rich = readRichDesign(site.theme);
  const isRich = !!(rich && isShippedTemplate(rich.templateId));
  // A block invitation draws in this page, so it fetches the faces its blocks
  // name (index.html no longer hands published pages the whole list). A rich
  // one draws inside its own frame, which carries its own fonts.
  useEffect(() => { if (!isRich) loadPageFonts(site.blocks ?? []); }, [isRich, site.blocks]);
  if (rich && isRich) {
    return <RichSite rich={rich} contacts={contacts} onRsvp={onRsvp} />;
  }

  const theme = site.theme ?? {};
  const accent = theme.accentColor || '#d8b45f';
  const bgColor = theme.backgroundColor || '#fafaf7';
  // Tiled across the page: a copy resized to the screen, not the upload.
  const bgImage = theme.backgroundImageUrl
    ? (thumbUrl(theme.backgroundImageUrl, Math.round((window.innerWidth || 420) * Math.min(window.devicePixelRatio || 1, 2))) ?? theme.backgroundImageUrl)
    : null;
  const musicSrc = theme.musicUrl ? (getPhotoUrl(theme.musicUrl) ?? theme.musicUrl) : null;
  const pageBackground = bgImage
    ? `${bgColor} url(${bgImage}) top center / contain repeat`
    : `radial-gradient(circle at 20% 0%, ${hexToRgba(accent, 0.18)} 0%, transparent 40%), radial-gradient(circle at 80% 100%, ${hexToRgba(accent, 0.14)} 0%, transparent 50%), ${bgColor}`;

  const ctx: RenderCtx = {
    accent,
    text: theme.textColor || (bgImage ? '#f5f5f5' : readableText(bgColor)),
    textScale: theme.textScale ?? 1,
    // The block RSVP form submits { guestName, attending }; map it onto the
    // v-invite RSVP endpoint so responses are actually stored (and forwarded).
    submitRsvp: onRsvp ? (p) => onRsvp({ name: p.guestName, attending: p.attending }) : undefined,
  };

  return (
    <div style={{
      minHeight: '100%', background: pageBackground, color: '#1a1a1a',
      fontFamily: '"Playfair Display", Georgia, serif',
      display: 'flex', justifyContent: 'center', position: 'relative',
    }}>
      {chrome && (
        <>
          <ParticleField
            kind={theme.particles}
            imageUrl={theme.particlesImageUrl ? (getPhotoUrl(theme.particlesImageUrl) ?? theme.particlesImageUrl) : null}
            color={theme.particlesColor || accent}
            fixed
          />
          <FingerTrail
            accent={theme.trailColor || accent}
            template={(theme.trailTemplate ?? 'sparkle') as TrailTemplate}
            imageUrl={theme.trailImageUrl ? (getPhotoUrl(theme.trailImageUrl) ?? theme.trailImageUrl) : null}
          />
          {musicSrc && <MusicPlayer src={musicSrc} accent={accent} />}
        </>
      )}
      <div style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 1 }}>
        <BlockList blocks={site.blocks ?? []} ctx={ctx} />
      </div>
    </div>
  );
}
