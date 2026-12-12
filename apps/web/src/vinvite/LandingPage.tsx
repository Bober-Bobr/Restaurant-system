import { Fragment, Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { Locale } from '../utils/translate';
import { useVInviteStore } from './store';
import { useViT, type ViKey } from './i18n';
import { useReveal } from './motion';
import { ViLogo, ViThemeToggle } from './VInviteApp';
import { usePromoShowcase } from './promoShowcase';
import { TIER_BENEFITS, TIER_ORDER, TIER_PRICE_CENTS, instagramHref, telegramHref } from './pricing';
import { usePlatformContacts } from '../hooks/usePlatformContacts';
import { formatSum } from '../utils/currency';
import { thumbUrl } from '../utils/photoUrl';
import { getTemplateMeta, type TemplateMeta } from './templates/meta';
import { brandOf, brandVars, type TemplateBrand } from './templateBrand';
import { coverOf } from './covers';
import {
  TEMPLATE_TIERS, submitInviteOrder, vinviteService,
  type InviteOrderReceipt, type PromoCard, type TemplateTier,
} from './api';
import { isPromoCode, normalizePromoCode, quoteOrder } from './promo';

// ── v-invite.uz/main — public marketing landing ──────────────────────────────
// What a visitor sees: hero → our work → prices. There is no sign-in or sign-up
// here; the product is sold, not self-served.
//
// TWO RULES SHAPE THIS FILE, and both are about the cheapest phone that opens it.
//
//  1. NOTHING ON IT RENDERS AN INVITATION until a visitor opens one. A card is a
//     picture and a name. The gallery used to run the real design inside every
//     card: measured on a throttled phone, 3.4 MB of artwork and half a minute
//     of work for six thumbnails. The pictures are in `covers.ts`.
//  2. NOTHING ON IT MOVES FOR EVER. The hero enters once and a heading slides in
//     once; after that an idle page does no work at all. And nothing re-renders
//     on scroll — see `ScrollProgress`.
//
// "Our work" is REAL published invitations the administrator picked. It is
// opt-in and the section does not render at all until they pick some: filling
// it with blank templates advertised unfinished goods as a portfolio.

// The live renderer, and everything it drags with it. Split out so it is fetched
// on the first preview rather than on page load.
const LivePreviewModal = lazy(() => import('./LivePreviewModal'));
// Type-only, so it is erased at build time and does NOT pull the chunk back in.
import type { PreviewTarget } from './LivePreviewModal';

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

// ── One thing the gallery can show ───────────────────────────────────────────
// A published invitation, reduced to what its card draws.
export type ShowcaseEntry = {
  id: string;
  name: string;
  meta: TemplateMeta | null;
  emoji: string;
  accent: string;
  card: PromoCard;
};

function workEntry(card: PromoCard): ShowcaseEntry {
  // A rich invitation borrows its design's emoji and accent; a block design has
  // neither, hence the fallbacks. Read from the METADATA, not the registry —
  // asking the registry here would pull every template's markup onto the page.
  const meta = card.templateId ? getTemplateMeta(card.templateId) : null;
  return {
    id: card.slug,
    name: card.name,
    meta,
    emoji: meta?.cover ?? '💌',
    accent: meta?.accent ?? card.accentColor ?? 'var(--vi-accent)',
    card,
  };
}

/**
 * The hairline across the top that says how far down the page you are.
 *
 * It writes its own transform, once per frame at most, and React is not told.
 * The position used to live in the PAGE's state, so every scroll event rendered
 * the whole page again — gallery, price list, order form — to move a 2px line.
 */
function ScrollProgress() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const room = document.documentElement.scrollHeight - window.innerHeight;
      const at = room > 0 ? Math.min(1, window.scrollY / room) : 0;
      if (ref.current) ref.current.style.transform = `scaleX(${at})`;
    };
    const ask = () => { if (!frame) frame = requestAnimationFrame(draw); };
    ask();
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', ask);
      window.removeEventListener('resize', ask);
    };
  }, []);
  return <div ref={ref} className="vi-lp-progress" style={{ transform: 'scaleX(0)' }} aria-hidden />;
}

export const ViLandingPage = () => {
  const t = useViT();
  const locale = useVInviteStore((s) => s.locale);
  const setLocale = useVInviteStore((s) => s.setLocale);
  const reveal = useReveal();
  const isMobile = useMediaQuery('(max-width: 860px)');
  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  const { items, templates, isLoading } = usePromoShowcase();

  const [params, setParams] = useSearchParams();
  const chooseTier = useCallback((tier: TemplateTier | null) => {
    const next = new URLSearchParams(params);
    if (tier) next.set('tier', tier); else next.delete('tier');
    // A tier is the choice now, so a design named in the URL is stale the
    // moment one is picked.
    next.delete('template');
    // `replace`: changing your mind five times should not mean five presses of
    // the browser Back button to leave the page.
    setParams(next, { replace: true });
  }, [params, setParams]);

  // Already in gallery order: the administrator's own, as dragged on the
  // showcase screen. The section renders only when there ARE works — filling it
  // with blank templates advertised unfinished goods as a portfolio.
  const work = useMemo(
    () => (items.kind === 'works' ? items.works.map(workEntry) : []),
    [items],
  );

  // The section holds its place while the list is on its way. Appearing late, it
  // pushed the price list down under whoever had already started reading it.
  const showWork = isLoading || work.length > 0;

  /**
   * The designs the administrator has not hidden.
   *
   * They are no longer named in the price list — a category is what is sold —
   * so the only thing left reading this is the marquee, which borrows their
   * names when no customer work has been chosen yet.
   */
  const onOffer = useMemo(
    () => templates.map((tpl) => getTemplateMeta(tpl.id)).filter((m): m is TemplateMeta => !!m),
    [templates],
  );

  /**
   * Which category is chosen.
   *
   * `?tier=` only. A `?template=` left over from the retired /pricing page's
   * links is deliberately NOT resolved to its design's tier any more: that
   * needed the per-template pricing query on every page load, and the mapping
   * it read is no longer what the shop sells. Such a link still lands on the
   * price list — it just arrives with nothing pre-chosen, which is the honest
   * outcome when the thing it named is not for sale on its own.
   */
  const selectedTier = useMemo<TemplateTier | null>(() => {
    const named = params.get('tier');
    return named && (TEMPLATE_TIERS as readonly string[]).includes(named)
      ? (named as TemplateTier)
      : null;
  }, [params]);

  const queryClient = useQueryClient();
  /**
   * Opening a card starts all three downloads at once — the renderer, the
   * invitation and its design. Left to the modal they would go one after the
   * other, each waiting to learn about the next.
   */
  const openWork = useCallback(({ card, name, emoji }: ShowcaseEntry) => {
    setPreview({ slug: card.slug, name, emoji });
    void queryClient.prefetchQuery({
      queryKey: ['vi-promo-work', card.slug],
      queryFn: () => vinviteService.getPromoWork(card.slug),
      staleTime: 60_000,
    });
    const { templateId } = card;
    if (templateId) void import('./templates/load').then((m) => m.loadTemplate(templateId)).catch(() => undefined);
  }, [queryClient]);

  const scrollTo = useCallback((id: string) => {
    if (id === 'top') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  /**
   * Arriving at `/main#pricing` — which is where `/pricing` now forwards to.
   *
   * The browser cannot do this itself: the section does not exist at the moment
   * the URL is read, because the price list is still being fetched. So it waits
   * for the element rather than for a timer, gives up after a few seconds
   * instead of polling a page that will never have one, and jumps rather than
   * smooth-scrolls — a slow glide down a page the visitor has only just landed
   * on reads as the page moving on its own.
   */
  const hash = typeof window !== 'undefined' ? window.location.hash.slice(1) : '';
  useEffect(() => {
    if (!hash) return;
    let tries = 0;
    const id = window.setInterval(() => {
      const el = document.getElementById(hash);
      if (el) { el.scrollIntoView({ block: 'start' }); window.clearInterval(id); }
      else if (++tries > 40) window.clearInterval(id);
    }, 100);
    return () => window.clearInterval(id);
  }, [hash]);

  const goPricing = () => scrollTo('pricing');
  const goWork = () => scrollTo(showWork ? 'work' : 'pricing');

  return (
    // `clip`, never `hidden`: hidden makes this a scroll container, and the
    // header's `position: sticky` then sticks to it instead of to the window.
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
      <ScrollProgress />

      <LandingHeader
        t={t} locale={locale} setLocale={setLocale}
        isMobile={isMobile} onNav={scrollTo} hasWork={showWork}
      />

      <main style={{ flex: 1 }}>
        <HeroSection t={t} onWork={goWork} onPricing={goPricing} />
        <NameStrip entries={work} fallback={onOffer} t={t} />
        {showWork && (
          <WorkSection t={t} entries={work} num="01" onOpen={openWork} />
        )}
        <PricingSection
          t={t} reveal={reveal} num={showWork ? '02' : '01'}
          selectedTier={selectedTier} onSelectTier={chooseTier}
        />
      </main>

      <footer style={{ borderTop: '1px solid var(--vi-border)', padding: '30px 20px' }}>
        <div style={{
          maxWidth: 1180, margin: '0 auto', display: 'flex', alignItems: 'center',
          gap: 14, flexWrap: 'wrap', justifyContent: 'space-between',
        }}>
          <div>
            <ViLogo size={30} />
            <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--vi-muted)' }}>{t('lp_footer_tag')}</p>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--vi-muted)' }}>
            © {new Date().getFullYear()} v-invite.uz — {t('lp_rights')}
          </p>
        </div>
      </footer>

      {/* The only live invitation on the page, and only once asked for. The
          fallback is blank rather than a spinner: the shell it opens into is
          already on screen, so a spinner inside a frame reads as an error. */}
      {preview && (
        <Suspense fallback={null}>
          {/* A customer's finished invitation, opened from the gallery. There is
              no "select": it was never on sale, and the thing that IS sold — a
              category — is chosen on its own card further down. */}
          <LivePreviewModal target={preview} onClose={() => setPreview(null)} />
        </Suspense>
      )}
    </div>
  );
};

// ── Header ───────────────────────────────────────────────────────────────────

const NAV_ITEMS: { id: string; label: ViKey }[] = [
  { id: 'work', label: 'lp_nav_work' },
  { id: 'pricing', label: 'lp_nav_pricing' },
];

function LandingHeader({ t, locale, setLocale, isMobile, onNav, hasWork }: {
  t: (k: ViKey) => string;
  locale: Locale;
  setLocale: (l: Locale) => void;
  isMobile: boolean;
  onNav: (id: string) => void;
  /** "Our work" is dropped from the nav when there is none — a link to a
      section that is not on the page does nothing and looks broken. */
  hasWork: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  // Here rather than on the page: only the header looks different once scrolled.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const items = hasWork ? NAV_ITEMS : NAV_ITEMS.filter((i) => i.id !== 'work');

  useEffect(() => { if (!isMobile) setMenuOpen(false); }, [isMobile]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  // Closing the sheet also releases the body scroll lock, but that only happens
  // once React commits — so the scroll has to wait for the next frame or it
  // would run against a still-locked body and do nothing.
  const go = (id: string) => {
    if (!menuOpen) { onNav(id); return; }
    setMenuOpen(false);
    requestAnimationFrame(() => requestAnimationFrame(() => onNav(id)));
  };

  const localeSelect = (compact: boolean) => (
    <select
      className="vi-select"
      style={compact
        ? { width: 'auto', padding: '8px 10px', fontSize: 13 }
        : { width: '100%', padding: '12px 14px', fontSize: 15 }}
      value={locale}
      onChange={(e) => setLocale(e.target.value as Locale)}
      aria-label="Language"
    >
      <option value="ru">RU — Русский</option>
      <option value="uz">UZ — Ozbekcha</option>
      <option value="en">EN — English</option>
    </select>
  );

  return (
    <header className={`vi-lp-head${stuck || menuOpen ? ' stuck' : ''}`}>
      <div className="vi-lp-head-bar">
        <button
          type="button"
          onClick={() => go('top')}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', display: 'flex' }}
          aria-label="v-invite.uz"
        >
          <ViLogo size={isMobile ? 28 : 34} />
        </button>

        <nav className="vi-lp-nav">
          {items.map((item) => (
            <button key={item.id} type="button" className="vi-lp-navlink" onClick={() => go(item.id)}>
              {t(item.label)}
            </button>
          ))}
        </nav>

        <div className="vi-lp-head-right">
          <span className="vi-lp-desktop-only">{localeSelect(true)}</span>
          <ViThemeToggle />

          {/* No sign-in or sign-up: this site has no self-serve accounts. */}

          <button
            type="button"
            className={`vi-lp-burger${menuOpen ? ' open' : ''}`}
            aria-label="Menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span /><span /><span />
          </button>
        </div>
      </div>

      {isMobile && (
        <>
          <div
            className={`vi-lp-sheet-scrim${menuOpen ? ' open' : ''}`}
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div className={`vi-lp-sheet${menuOpen ? ' open' : ''}`}>
            <nav style={{ display: 'grid', gap: 4 }}>
              {items.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  className="vi-lp-sheet-link"
                  style={{ transitionDelay: menuOpen ? `${60 + i * 45}ms` : '0ms' }}
                  onClick={() => go(item.id)}
                >
                  {t(item.label)}
                  <span aria-hidden="true">→</span>
                </button>
              ))}
            </nav>
            <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
              {localeSelect(false)}
            </div>
          </div>
        </>
      )}
    </header>
  );
}

// ── Shared section furniture ─────────────────────────────────────────────────

function SectionHead({ num, kicker, title, sub, reveal }: {
  num: string; kicker: string; title: string; sub: string;
  /** Omitted where the heading must simply be there — "our work" is still. */
  reveal?: (el: HTMLElement | null) => void;
}) {
  return (
    <div ref={reveal} className={reveal ? 'vi-r vi-r-up' : undefined} style={{ maxWidth: 720, margin: '0 auto 46px' }}>
      <div className="vi-lp-sec-head">
        <span className="vi-lp-sec-num">{num}</span>
        <span className="vi-lp-kicker" style={{ margin: 0 }}>{kicker}</span>
        <span className="vi-lp-sec-rule" />
      </div>
      <h2 className="vi-lp-display">{title}</h2>
      <p style={{ margin: '14px 0 0', fontSize: 16.5, lineHeight: 1.6, color: 'var(--vi-muted)', maxWidth: 560 }}>
        {sub}
      </p>
    </div>
  );
}

// A line of names between the hero and the gallery, cut off softly at both ends.
// It used to scroll for ever; a band that never stops is work a phone never
// stops doing, on screen or off it.
function NameStrip({ entries, fallback, t }: {
  entries: ShowcaseEntry[];
  /** Design names, for a site with no published work chosen yet. */
  fallback: TemplateMeta[];
  t: (k: ViKey) => string;
}) {
  const names = entries.length > 0
    ? entries.map((e) => ({ key: e.id, emoji: e.emoji, name: e.name }))
    : fallback.map((m) => ({ key: m.id, emoji: m.cover, name: t(m.nameKey as ViKey) }));
  // The strip keeps its height while the names are on their way, so nothing
  // below it jumps when they arrive.
  return (
    <div className="vi-lp-names">
      {names.map((n) => (
        <span className="vi-lp-names-item" key={n.key}>
          <span className="vi-lp-names-dot" />
          <span style={{ fontSize: 17 }}>{n.emoji}</span>
          {n.name}
        </span>
      ))}
    </div>
  );
}

// ── Hero ─────────────────────────────────────────────────────────────────────
// Type only. The two live invitation cards that used to sit beside it were the
// single most expensive thing on the site — measured, they fetched over a
// megabyte of one design's photographs before a visitor had asked to see
// anything — and the counters beside them ("12 designs, 3 languages") were
// removed on request.

function HeroSection({ t, onWork, onPricing }: {
  t: (k: ViKey) => string; onWork: () => void; onPricing: () => void;
}) {
  /**
   * The headline rises word by word, each one slightly behind the last.
   *
   * The separating space sits OUTSIDE `.vi-lp-word`, and that is the whole of
   * it: the class is `display: inline-block`, and a space at the END of an
   * inline-block's content is trailing whitespace on that box's last line, so
   * CSS removes it. Inside the box the words rendered flush against each other
   * — measured, "которые" ended at x=303 and "запомнят" began at x=302.
   *
   * A `&nbsp;` would also have shown a gap and would have been wrong: the
   * headline has to wrap on a phone, and a non-breaking space is precisely the
   * instruction not to.
   */
  const line1 = t('lp_hero_title_1').split(' ');
  const line2 = t('lp_hero_title_2').split(' ');
  let wordIndex = 0;
  const word = (w: string, gradient = false) => {
    const delay = 220 + wordIndex * 85;
    wordIndex += 1;
    return (
      <Fragment key={`${w}-${delay}`}>
        <span className="vi-lp-word" style={{ animationDelay: `${delay}ms` }}>
          <span className={gradient ? 'vi-lp-gradient' : undefined}>{w}</span>
        </span>{' '}
      </Fragment>
    );
  };

  return (
    <section className="vi-lp-hero vi-lp-hero-solo">
      <div className="vi-lp-hero-grid">
        <div className="vi-lp-hero-copy">
          <span className="vi-pop vi-lp-badge" style={{ animationDelay: '80ms' }}>
            ✨ {t('lp_badge')}
          </span>

          <h1 className="vi-lp-h1">
            <span style={{ display: 'block', overflow: 'hidden', paddingBottom: 4 }}>
              {line1.map((w) => word(w))}
            </span>
            <span style={{ display: 'block', overflow: 'hidden', paddingBottom: 4 }}>
              {line2.map((w) => word(w, true))}
            </span>
          </h1>

          <p className="vi-fade-up vi-lp-hero-sub" style={{ animationDelay: '620ms' }}>
            {t('lp_hero_sub')}
          </p>

          <div className="vi-fade-up vi-lp-hero-cta" style={{ animationDelay: '760ms' }}>
            <button type="button" className="vi-btn vi-btn-primary" onClick={onWork}>
              👁 {t('lp_cta_secondary')}
            </button>
            <button type="button" className="vi-btn vi-btn-ghost" onClick={onPricing}>
              💎 {t('lp_nav_pricing')}
            </button>
          </div>
        </div>
      </div>

      <div className="vi-fade-up vi-lp-scroll" style={{ animationDelay: '1100ms' }}>
        <span style={{ fontSize: 11.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--vi-muted)', fontWeight: 700 }}>
          {t('lp_scroll')}
        </span>
        <span style={{
          width: 24, height: 38, borderRadius: 999, border: '2px solid var(--vi-border)',
          display: 'flex', justifyContent: 'center', paddingTop: 7,
        }}>
          <span style={{ width: 4, height: 7, borderRadius: 999, background: 'var(--vi-accent)' }} />
        </span>
      </div>
    </section>
  );
}

// ── A design, drawn without rendering it ─────────────────────────────────────
// What a card shows when there is no picture to show: a block invitation with no
// photo of its own, or a design whose cover has not been rendered. Everything in
// it comes from
// the design's own palette and display face (templateBrand.ts), so a row of
// them reads as a shelf of different products — and it costs no requests at
// all, which is the entire point.

function DesignPoster({ emoji, name, accent, brand, dark, caption }: {
  emoji: string; name: string; accent: string; brand: TemplateBrand; dark: boolean;
  caption?: string;
}) {
  return (
    <span className="vi-poster" style={{ ...brandVars(brand, dark), ['--pa' as string]: accent }}>
      <span className="vi-poster-glow" aria-hidden />
      <span className="vi-poster-rule" aria-hidden />
      <span className="vi-poster-emoji" aria-hidden>{emoji}</span>
      <span className="vi-poster-name">{name}</span>
      {caption && <span className="vi-poster-caption">{caption}</span>}
      <span className="vi-poster-rule" aria-hidden />
    </span>
  );
}

// ── Our work ─────────────────────────────────────────────────────────────────
// Finished invitations, as a slider. Nothing here is for sale — an invitation
// belongs to the customer whose wedding it was — so there is no price and no
// "select", only the name and the way in.
//
// A slider rather than a grid: a studio accumulates work indefinitely, and a
// grid of everything ever published turns the page into a scroll. It is built
// on native scroll-snap, so a phone flicks through it with no JS at all and the
// buttons are an addition for pointer users rather than the mechanism.

function WorkSection({ t, entries, num, onOpen }: {
  t: (k: ViKey) => string;
  entries: ShowcaseEntry[];
  num: string;
  onOpen: (entry: ShowcaseEntry) => void;
}) {
  const dark = useVInviteStore((s) => s.uiTheme) === 'dark';
  const railRef = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  /**
   * Whether the rail needs the centring gutter.
   *
   * The card the reader is on sits in the middle, and reaching the middle with
   * the FIRST card requires half a rail of empty space in front of it. That is
   * right while there is more work than fits — and silly when there is not: a
   * gallery of four on a wide screen would show one card marooned in the centre
   * with the other three off to the right and a screen's worth of nothing on
   * the left.
   *
   * So the gutter is conditional, and the condition is measured rather than
   * guessed at a breakpoint.
   */
  const [needsGutter, setNeedsGutter] = useState(false);

  // The arrows are disabled at the ends rather than wrapping around: a slider
  // that silently jumps back to the first card reads as having lost your place.
  const atEnds = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 2);
    // A tolerance, not equality — fractional zoom leaves a sub-pixel remainder
    // and the last card could never be reached.
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
  }, []);

  const measure = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    atEnds();

    // Measured against the WRAPPER, not the rail: the rail's own width already
    // includes whatever gutter is currently applied, so asking it would answer
    // a question about the last answer.
    const card = el.firstElementChild as HTMLElement | null;
    const avail = el.parentElement?.clientWidth ?? 0;
    if (card && avail > 0) {
      const GAP = 18;
      const natural = entries.length * card.offsetWidth + (entries.length - 1) * GAP;
      setNeedsGutter(natural > avail);
    }
  }, [entries.length, atEnds]);

  useEffect(() => {
    measure();
    const el = railRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [measure, entries.length]);

  const page = (dir: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    // One card at a time, taken from the first child's real width, so the step
    // follows the layout instead of a number that has to be kept in step with
    // the CSS.
    const card = el.firstElementChild as HTMLElement | null;
    const step = card ? card.offsetWidth + 18 : el.clientWidth * 0.8;
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <section id="work" style={{ padding: '90px 20px', scrollMarginTop: 70 }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <SectionHead
          num={num} kicker={t('work_kicker')} title={t('work_title')}
          sub={t('work_sub')}
        />

        {/* No reveal anywhere in this section: the work is simply there. */}
        <div className="vi-slider">
          <div
            className={`vi-slider-rail${needsGutter ? ' is-centred' : ''}`}
            ref={railRef}
            onScroll={atEnds}
          >
            {entries.map((entry, i) => (
              <WorkCard
                key={entry.id} t={t} entry={entry} index={i} dark={dark}
                onOpen={onOpen}
              />
            ))}
            {/* Not here yet: empty frames of exactly a card's size. */}
            {entries.length === 0 && [0, 1, 2, 3].map((i) => (
              <span key={i} className="vi-work vi-slider-slide is-empty" aria-hidden>
                <span className="vi-work-stage" />
                <span className="vi-work-foot"><span className="vi-work-name">&nbsp;</span></span>
              </span>
            ))}
          </div>

          {/* Hidden entirely when everything already fits — two dead arrows are
              worse than none. */}
          {!(atStart && atEnd) && (
            <div className="vi-slider-nav">
              <button type="button" className="vi-slider-btn" onClick={() => page(-1)}
                disabled={atStart} aria-label={t('slider_prev')}>‹</button>
              <button type="button" className="vi-slider-btn" onClick={() => page(1)}
                disabled={atEnd} aria-label={t('slider_next')}>›</button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * One card in the gallery: a picture of the invitation's cover and the name of
 * the people it was made for.
 *
 * A picture, not the invitation. It costs a few kilobytes, decodes off the main
 * thread, is not fetched until it is nearly on screen, and then does nothing —
 * there is no frame, no script and no animation in this section. Opening the
 * card is what runs the real thing.
 *
 * Memoised, because the rail re-renders when its arrows reach an end and not one
 * card changes when it does.
 */
const WorkCard = memo(function WorkCard({ t, entry, index, dark, onOpen }: {
  t: (k: ViKey) => string;
  entry: ShowcaseEntry;
  index: number;
  dark: boolean;
  onOpen: (entry: ShowcaseEntry) => void;
}) {
  const cover = coverOf(entry.card.templateId);
  const photo = thumbUrl(entry.card.photoUrl, 320);
  const [broken, setBroken] = useState(false);
  const src = cover?.src ?? photo;

  return (
    <button
      type="button"
      className="vi-work vi-slider-slide"
      onClick={() => onOpen(entry)}
      aria-label={`${t('work_open')} — ${entry.name}`}
    >
      <span className="vi-work-stage">
        {src && !broken ? (
          <>
            <img
              className="vi-work-pic" alt="" width={268} height={429}
              src={src} srcSet={cover?.srcSet}
              loading="lazy" decoding="async"
              onError={() => setBroken(true)}
            />
            {/* A customer's own photo already says whose it is, and has no
                space set aside for lettering. */}
            {cover && (
              <span className="vi-work-names" data-ink={cover.ink} style={{ top: `${cover.y}%` }}>
                {entry.name}
              </span>
            )}
          </>
        ) : (
          <DesignPoster
            emoji={entry.emoji}
            name={entry.name}
            accent={entry.accent}
            brand={brandOf(entry.meta ?? { id: entry.id, accent: entry.accent })}
            dark={dark}
          />
        )}
      </span>

      <span className="vi-work-foot">
        <span className="vi-work-dot" style={{ background: entry.accent }} />
        <span className="vi-work-name">{entry.name}</span>
        <span className="vi-work-open">👁 {t('work_open')}</span>
        <span className="vi-work-num">{String(index + 1).padStart(2, '0')}</span>
      </span>
    </button>
  );
});

// ── Prices ───────────────────────────────────────────────────────────────────
// This was its own page. It is here because a visitor deciding what to buy
// should not have to leave the page that convinced them.
//
// WHAT IS SOLD IS A CATEGORY. The three are a ladder — each buys more elaborate
// work than the last — and that is the decision a customer can actually make
// before speaking to anyone: which of these is the evening worth. The designs
// are deliberately NOT listed here. Naming them turned the price list back into
// a catalog and asked the reader to commit to a specific design when the thing
// being bought is a level of work; which design it ends up being is settled in
// the conversation that follows. Finished examples live in "our work" above.
//
// Price and benefits come from `TIER_PRICE_CENTS` / `TIER_BENEFITS` — one table,
// not twelve per-template rows.

const TIER_ACCENT: Record<TemplateTier, string> = {
  STANDARD: 'var(--vi-muted)',
  PREMIUM: 'var(--vi-accent)',
  LUXURY: '#c9a96a',
};

/** The ladder, drawn. One mark for Standard, three for Luxury. */
const TIER_MARKS: Record<TemplateTier, number> = { STANDARD: 1, PREMIUM: 2, LUXURY: 3 };

function PricingSection({ t, reveal, num, selectedTier, onSelectTier }: {
  t: (k: ViKey) => string;
  reveal: (el: HTMLElement | null) => void;
  num: string;
  selectedTier: TemplateTier | null;
  onSelectTier: (tier: TemplateTier | null) => void;
}) {
  const contactFor = usePlatformContacts();
  const contact = contactFor('vinvite');

  return (
    <section id="pricing" style={{ padding: '90px 0 90px', scrollMarginTop: 70 }}>
      <div style={{ maxWidth: 1180, margin: '0 auto', padding: '0 20px' }}>
        <SectionHead
          num={num} kicker={t('pricing_kicker')} title={t('pricing_title')}
          sub={t('pricing_sub')} reveal={reveal}
        />
      </div>

      <p style={{
        margin: '0 auto 26px', maxWidth: 520, padding: '0 20px',
        textAlign: 'center', fontSize: 14, color: 'var(--vi-muted)',
      }}>
        {selectedTier ? t('pricing_tier_chosen') : t('pricing_pick_tier')}
      </p>

      <TierSlider t={t} selectedTier={selectedTier} onSelectTier={onSelectTier} />

      <OrderForm t={t} tier={selectedTier} />

      {/* Contact details, exactly as the system administrator entered them.
          Rendered only where a value exists — an empty row would advertise a
          channel the studio does not actually answer. */}
      <div ref={reveal} className="vi-r vi-r-up" style={{ margin: '46px auto 0', maxWidth: 560, padding: '0 20px', textAlign: 'center' }}>
        <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: 'var(--vi-muted)' }}>
          {t('pricing_contact')}
        </p>
        <div style={{ marginTop: 18, display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          {contact.phone.trim() && (
            <ContactLink href={`tel:${contact.phone.replace(/\s+/g, '')}`} icon="📞" label={contact.phone} />
          )}
          {contact.telegram.trim() && (
            <ContactLink href={telegramHref(contact.telegram)} icon="✈️" label={contact.telegram} />
          )}
          {contact.instagram.trim() && (
            <ContactLink href={instagramHref(contact.instagram)} icon="📷" label={contact.instagram} />
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * The three categories as a carousel, the chosen one held in the centre.
 *
 * Centred rather than left-aligned because the point of the control is the
 * LADDER: what a tier costs only means something beside the one below and the
 * one above it, so the chosen card sits in the middle with its neighbours
 * visible at its shoulders. Left-aligning would put Luxury alone against the
 * edge of the screen with nothing to be more expensive than.
 *
 * The centring is done twice over, and both are needed. `scroll-snap-align:
 * center` is what a finger lands on; the `scrollTo` below is what a click on a
 * neighbour does, because pressing a card must bring it in rather than leave
 * the reader to drag it there.
 */
function TierSlider({ t, selectedTier, onSelectTier }: {
  t: (k: ViKey) => string;
  selectedTier: TemplateTier | null;
  onSelectTier: (tier: TemplateTier | null) => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<TemplateTier, HTMLDivElement>());

  /**
   * Bring the chosen category to the middle.
   *
   * Two deliberate choices here.
   *
   * `scrollTo`, not `scrollIntoView`: the latter scrolls every scrollable
   * ancestor, so on the first paint it would drag the PAGE down to the price
   * list as well — a page that jumps to its middle as it loads.
   *
   * And the animation is left to CSS (`scroll-behavior` on the rail) rather
   * than passed as `behavior: 'smooth'` here. That keeps this function
   * deterministic — it sets a position, and the position is the thing worth
   * being sure of — and it means the reduced-motion block that already governs
   * the rail governs this too, instead of the preference having to be checked
   * again in script. The first paint is instant because the rail only gains
   * `scroll-behavior: smooth` once it is settled, for the same reason: a page
   * that scrolls itself sideways while loading reads as broken, and `?tier=` in
   * the URL means the card should simply already be there.
   */
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const tier = selectedTier ?? TIER_ORDER[Math.floor(TIER_ORDER.length / 2)];
    const card = tier ? cardRefs.current.get(tier) : null;
    const rail = railRef.current;
    if (!card || !rail) return;
    rail.scrollTo({ left: card.offsetLeft - (rail.clientWidth - card.clientWidth) / 2 });
    if (!settled) setSettled(true);
  }, [selectedTier, settled]);

  /**
   * Which cards have their details open.
   *
   * Per card rather than one-at-a-time: the reason to open two is to compare
   * them, and closing the one you were reading to look at the next is the
   * opposite of what the ladder is for.
   */
  const [open, setOpen] = useState<Partial<Record<TemplateTier, boolean>>>({});

  return (
    <div className="vi-tierslider">
      <div className={`vi-tierslider-rail${settled ? ' is-settled' : ''}`} ref={railRef}>
        {TIER_ORDER.map((tier) => {
          const chosen = selectedTier === tier;
          const isOpen = open[tier] === true;
          const panelId = `tier-details-${tier.toLowerCase()}`;
          return (
            <div
              key={tier}
              data-tier={tier}
              data-selected={chosen ? 'yes' : 'no'}
              ref={(el) => { if (el) cardRefs.current.set(tier, el); else cardRefs.current.delete(tier); }}
              className={`vi-tiercard${chosen ? ' chosen' : ''}`}
              style={{ ['--tier-accent' as string]: TIER_ACCENT[tier] }}
            >
              {/* The head is the control. A card that says "Premium" and only
                  responds to a small button in its corner is a card people
                  press three times and report as broken. */}
              <button
                type="button"
                className="vi-tiercard-head"
                aria-pressed={chosen}
                onClick={() => onSelectTier(chosen ? null : tier)}
              >
                <span className="vi-tiercard-marks" aria-hidden>
                  {Array.from({ length: TIER_MARKS[tier] }, (_, i) => <i key={i} />)}
                </span>
                <span className="vi-tiercard-name">{t(`tier_${tier.toLowerCase()}` as ViKey)}</span>
                <span className="vi-tiercard-price">
                  <strong>{formatSum(TIER_PRICE_CENTS[tier])}</strong>
                </span>
                <span className="vi-tiercard-pick">
                  {chosen ? `✓ ${t('pricing_tier_picked')}` : t('pricing_tier_pick')}
                </span>
              </button>

              {/* The prose and the benefit list wait behind a button. The card
                  leads with the decision — which rung, what it costs — and three
                  cards each opening with a paragraph and four bullets buried
                  that, especially on a phone, where it pushed the next rung off
                  the screen. The toggle sits OUTSIDE the head button: a button
                  inside a button is invalid markup and the inner one is ignored.

                  Rendered only when open rather than hidden with CSS, so the
                  text is not read out by a screen reader (or found by ctrl-F)
                  while it is folded away. */}
              <div className="vi-tiercard-more">
                <button
                  type="button"
                  className="vi-tiercard-toggle"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpen((prev) => ({ ...prev, [tier]: !prev[tier] }))}
                >
                  {isOpen ? t('pricing_details_hide') : t('pricing_details_show')}
                </button>

                {isOpen && (
                  <div id={panelId} className="vi-tiercard-details">
                    <p className="vi-tiercard-desc">{t(`pricing_${tier.toLowerCase()}_desc` as ViKey)}</p>
                    {/* Shared keys across the tiers, so the ladder reads as one
                        list growing rather than three lists saying similar
                        things — see TIER_BENEFITS. */}
                    <ul className="vi-tiercard-list">
                      {TIER_BENEFITS[tier].map((key) => (
                        <li key={key} className="vi-tiercard-benefit">
                          <span className="vi-tiercard-tick" aria-hidden>✓</span>
                          <span>{t(`pricing_b_${key}` as ViKey)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The order form: the chosen category, a name, a phone number and an optional
 * partner promo code.
 *
 * The quote shown here is a PREVIEW computed from `promo.ts`; the server prices
 * the order again from its own copy and the confirmation shows what it wrote.
 * The browser never sends a figure — see `submitInviteOrder`.
 *
 * Two deliberate behaviours around the code:
 *  · It is folded to uppercase as it is typed, because that is how the codes are
 *    printed and stored; a lowercase keyboard must not cost anyone the discount.
 *  · "Not recognised" waits for the field to be left (or for a submit). Shown on
 *    every keystroke, it would call "EMI" wrong on the way to "EMIR".
 *
 * An unrecognised code BLOCKS the submit rather than being dropped: sending the
 * order at full price after the customer typed a code would quote them more than
 * they expected without saying so.
 */
function OrderForm({ t, tier }: { t: (k: ViKey) => string; tier: TemplateTier | null }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [promo, setPromo] = useState('');
  const [promoTouched, setPromoTouched] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'missing' | 'error'>('idle');
  const [receipt, setReceipt] = useState<InviteOrderReceipt | null>(null);

  const promoFilled = normalizePromoCode(promo) !== '';
  const promoValid = promoFilled && isPromoCode(promo);
  const promoBad = promoFilled && !promoValid;
  const showBad = promoBad && promoTouched;
  /**
   * The category is OPTIONAL, so this quotes `null` happily: the summary then
   * carries the category row alone and no figures. A visitor who just wants to
   * be rung back should not have to price their wedding to do it.
   */
  const quote = quoteOrder(tier, promoValid ? promo : null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (state === 'sending') return;
    if (!name.trim() || !phone.trim()) { setState('missing'); return; }
    if (promoBad) { setPromoTouched(true); return; }
    setState('sending');
    try {
      const result = await submitInviteOrder({
        name: name.trim(),
        phone: phone.trim(),
        tier,
        promoCode: promoValid ? normalizePromoCode(promo) : null,
      });
      setReceipt(result);
      setState('idle');
    } catch {
      setState('error');
    }
  };

  const accent = tier ? TIER_ACCENT[tier] : 'var(--vi-accent)';
  const tierName = (x: TemplateTier | null) =>
    (x ? t(`tier_${x.toLowerCase()}` as ViKey) : t('ord_no_tier'));

  return (
    <div id="order" className="vi-order" style={{ ['--tier-accent' as string]: accent }}>
      <div className="vi-card vi-order-card" data-tier={tier ?? undefined}>
        {receipt ? (
          <div className="vi-order-done" role="status">
            <div className="vi-order-done-mark" aria-hidden>✓</div>
            <h3 className="vi-order-title">{t('ord_done_title')}</h3>
            <p className="vi-order-sub" style={{ margin: 0 }}>{t('ord_done')}</p>
            {/* The server's figures, not the preview's. */}
            <OrderSum t={t} tierLabel={tierName(receipt.tier)} {...receipt} />
            <button
              type="button" className="vi-btn vi-btn-ghost"
              onClick={() => { setReceipt(null); setPromo(''); setPromoTouched(false); }}
            >
              {t('ord_done_again')}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <h3 className="vi-order-title">{t('ord_title')}</h3>
            <p className="vi-order-sub">{tier ? t('ord_sub') : t('ord_pick_first')}</p>

            {/* Nothing here is disabled while no category is chosen. The form
                used to grey itself out until one was picked, which made choosing
                a price the price of asking a question. */}
            <div className="vi-order-grid">
              <label>
                <span className="vi-label">{t('ord_name')}</span>
                <input
                  className="vi-input" value={name} maxLength={120} autoComplete="name"
                  placeholder={t('ord_name_ph')}
                  onChange={(e) => { setName(e.target.value); if (state === 'missing') setState('idle'); }}
                />
              </label>
              <label>
                <span className="vi-label">{t('ord_phone')}</span>
                <input
                  className="vi-input" value={phone} maxLength={40} type="tel" inputMode="tel"
                  autoComplete="tel" placeholder={t('ord_phone_ph')} required
                  onChange={(e) => { setPhone(e.target.value); if (state === 'missing') setState('idle'); }}
                />
              </label>
            </div>

            <label className="vi-order-promo">
              <span className="vi-label">
                {t('ord_promo')} <em className="vi-order-label-opt">· {t('ord_promo_opt')}</em>
              </span>
              <input
                className="vi-input" value={promo} maxLength={60}
                autoComplete="off" autoCapitalize="characters" spellCheck={false}
                data-state={promoValid ? 'ok' : showBad ? 'bad' : undefined}
                aria-invalid={showBad || undefined}
                onChange={(e) => setPromo(e.target.value.toUpperCase())}
                onBlur={() => setPromoTouched(true)}
              />
              <span
                className={`vi-order-hint${promoValid ? ' is-ok' : showBad ? ' is-bad' : ''}`}
                aria-live="polite"
              >
                {promoValid ? `✓ ${t('ord_promo_ok')}` : showBad ? t('ord_promo_bad') : t('ord_promo_hint')}
              </span>
            </label>

            <OrderSum t={t} tierLabel={tierName(quote.tier)} {...quote} />

            {/* A code with no category yet. It IS worth something, but not a
                number we can put on the screen — the discount is per category.
                Saying so beats showing a code that appears to do nothing. */}
            {promoValid && !tier && <p className="vi-order-hint">{t('ord_promo_after')}</p>}

            {state === 'missing' && <p className="vi-order-err" role="alert">{t('ord_required')}</p>}
            {state === 'error' && <p className="vi-order-err" role="alert">{t('ord_error')}</p>}

            <button
              type="submit" className="vi-btn vi-btn-primary vi-order-submit"
              disabled={state === 'sending'}
            >
              {state === 'sending' ? t('ord_sending') : t('ord_submit')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * Category → price → discount → total. The full price is struck only when
 * something came off it.
 *
 * With no category the money rows are absent entirely rather than showing
 * zeroes: a quoted price of nothing is worse than an undecided one. The
 * category row still renders, so the summary says what was left open.
 */
function OrderSum({ t, tierLabel, promoCode, listCents, discountCents, totalCents }: {
  t: (k: ViKey) => string;
  tierLabel: string;
  promoCode: string | null;
  listCents: number | null;
  discountCents: number | null;
  totalCents: number | null;
}) {
  const priced = listCents != null && totalCents != null;
  const off = discountCents ?? 0;
  return (
    <dl className="vi-order-sum">
      <div><dt>{t('ord_category')}</dt><dd>{tierLabel}</dd></div>
      {priced && (
        <div>
          <dt>{t('ord_list')}</dt>
          <dd className={off > 0 ? 'is-struck' : undefined}>{formatSum(listCents)}</dd>
        </div>
      )}
      {priced && off > 0 && (
        <div className="is-discount">
          <dt>{t('ord_discount')}{promoCode ? ` · ${promoCode}` : ''}</dt>
          <dd>− {formatSum(off)}</dd>
        </div>
      )}
      {priced && <div className="is-total"><dt>{t('ord_total')}</dt><dd>{formatSum(totalCents)}</dd></div>}
    </dl>
  );
}

function ContactLink({ href, icon, label }: { href: string; icon: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="vi-card"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 16px',
        fontSize: 14.5, fontWeight: 650, textDecoration: 'none', color: 'inherit',
      }}
    >
      <span aria-hidden>{icon}</span>
      {label}
    </a>
  );
}
