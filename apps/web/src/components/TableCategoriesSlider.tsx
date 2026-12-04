import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tableCategoryService } from '../services/tableCategory.service';
import type { TableCategory } from '../types/domain';
import { formatSum } from '../utils/currency';
import { CATEGORY_LABEL_KEY, type MenuCategory } from '../utils/menuCategories';
import { dishName } from '../utils/menuI18n';
import { getPhotoUrl, thumbProps } from '../utils/photoUrl';
import type { Locale, translate } from '../utils/translate';

/**
 * "View tables" — every table package the section offers, as a slider, with a
 * way straight on into a new booking. Opened from the Small Banquets header.
 *
 * - **Read-only.** The same list the Table categories page edits
 *   (`['tableCategories']`, so one cache entry serves both); retired packages
 *   are left out, since nobody can be booked onto one.
 * - **Portalled to the body**, like the order sheet: a full-screen overlay
 *   inside a transformed ancestor is sized to that ancestor, not the screen.
 *   The portal leaves the layout's `.svr-theme` subtree, so the overlay
 *   carries the class itself.
 * - Native scroll-snap does the sliding, so a finger flicks through it with no
 *   script; the arrows, dots and the keyboard set `scrollLeft` on the rail.
 */

type T = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => string;

/** The packages worth showing: active ones, in the section's own order. */
export function visibleTableCategories(list: TableCategory[]): TableCategory[] {
  return list
    .filter((one) => one.isActive !== false)
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

/** The package's photos: its gallery, else its single photo. */
export function tableCategoryPhotos(category: Pick<TableCategory, 'photos' | 'photoUrl'>): string[] {
  const gallery = Array.isArray(category.photos) ? category.photos.filter((p) => typeof p === 'string' && p) : [];
  if (gallery.length) return gallery;
  return category.photoUrl ? [category.photoUrl] : [];
}

const parseCats = (raw: string | undefined): MenuCategory[] =>
  (raw ?? '')
    .split(',')
    .map((s) => s.trim() as MenuCategory)
    .filter((s) => s in CATEGORY_LABEL_KEY);

export function TableCategoriesSlider({
  open, onClose, onNewBooking, t, locale,
}: {
  open: boolean;
  onClose: () => void;
  onNewBooking: () => void;
  t: T;
  locale: Locale;
}) {
  const { data = [], isLoading, isError } = useQuery({
    queryKey: ['tableCategories'],
    queryFn: () => tableCategoryService.list(),
    enabled: open,
  });
  const categories = visibleTableCategories(data);

  const railRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  const goTo = useCallback((index: number) => {
    const rail = railRef.current;
    if (!rail) return;
    const cards = rail.querySelectorAll<HTMLElement>('[data-slide]');
    const card = cards[Math.max(0, Math.min(cards.length - 1, index))];
    if (!card) return;
    // scrollLeft, never scrollIntoView: the latter scrolls every scrollable
    // ancestor too.
    rail.scrollLeft = card.offsetLeft - (rail.clientWidth - card.offsetWidth) / 2;
  }, []);

  // Which card is centred — read off the rail, so a swipe and a button agree.
  const onScroll = () => {
    const rail = railRef.current;
    if (!rail) return;
    const middle = rail.scrollLeft + rail.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    rail.querySelectorAll<HTMLElement>('[data-slide]').forEach((card, i) => {
      const dist = Math.abs(card.offsetLeft + card.offsetWidth / 2 - middle);
      if (dist < bestDist) { bestDist = dist; best = i; }
    });
    setActive(best);
  };

  useEffect(() => {
    if (!open) return;
    setActive(0);
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      previous?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(active + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(active - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, active, goTo, onClose]);

  if (!open) return null;

  const count = categories.length;

  return createPortal(
    <div className="svr-theme tcs-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="tcs-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tcs-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="tcs-head">
          <div>
            <p className="tcs-eyebrow">{t('section_small_banquets')}</p>
            <h2 id="tcs-title" className="tcs-title">{t('tcs_title')}</h2>
          </div>
          {count > 0 && <p className="tcs-count" aria-live="polite">{active + 1} / {count}</p>}
        </header>

        <div className="tcs-body">
          {isLoading ? (
            <p className="tcs-empty">{t('loading')}</p>
          ) : isError ? (
            <p className="tcs-empty">{t('tcs_error')}</p>
          ) : count === 0 ? (
            <p className="tcs-empty">{t('no_table_categories_yet')}</p>
          ) : (
            <>
              <div className="tcs-rail" ref={railRef} onScroll={onScroll}>
                {categories.map((category, i) => (
                  <Slide key={category.id} category={category} t={t} locale={locale} current={i === active} />
                ))}
              </div>
              {count > 1 && (
                <>
                  <button type="button" className="tcs-arrow is-prev" onClick={() => goTo(active - 1)}
                    disabled={active === 0} aria-label={t('tcs_prev')}>‹</button>
                  <button type="button" className="tcs-arrow is-next" onClick={() => goTo(active + 1)}
                    disabled={active === count - 1} aria-label={t('tcs_next')}>›</button>
                  <div className="tcs-dots">
                    {categories.map((category, i) => (
                      <button key={category.id} type="button"
                        className={`tcs-dot${i === active ? ' is-on' : ''}`}
                        aria-label={category.name} aria-current={i === active ? 'true' : undefined}
                        onClick={() => goTo(i)} />
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <footer className="tcs-foot">
          <button type="button" className="tcs-back" onClick={onClose}>← {t('back')}</button>
          <button type="button" className="tcs-book" onClick={onNewBooking}>
            <span aria-hidden="true">+</span> {t('bw_new_booking')}
          </button>
        </footer>
      </div>
      <style>{TCS_CSS}</style>
    </div>,
    document.body,
  );
}

function Slide({ category, t, locale, current }: { category: TableCategory; t: T; locale: Locale; current: boolean }) {
  const photos = tableCategoryPhotos(category);
  const [shown, setShown] = useState(0);
  const cover = photos[Math.min(shown, photos.length - 1)];
  const cats = parseCats(category.includedCategories);
  const dishes = category.packageItems ?? [];

  return (
    <article data-slide className={`tcs-card${current ? ' is-current' : ''}`} aria-label={category.name}>
      <div className="tcs-media">
        {cover ? (
          <img {...thumbProps(getPhotoUrl(cover), 760, true)} alt="" className="tcs-photo" />
        ) : (
          <div className="tcs-photo tcs-letter" aria-hidden="true">{category.name.trim().charAt(0).toUpperCase()}</div>
        )}
        <div className="tcs-price">
          <strong>{formatSum(category.ratePerPerson)}</strong>
          <span>/ {t('person')}</span>
        </div>
        {photos.length > 1 && (
          <div className="tcs-thumbs">
            {photos.slice(0, 6).map((url, i) => (
              <button key={url + i} type="button" className={`tcs-thumb${i === shown ? ' is-on' : ''}`}
                onClick={() => setShown(i)} aria-label={`${i + 1} / ${photos.length}`}>
                <img {...thumbProps(getPhotoUrl(url), 56)} alt="" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="tcs-info">
        <h3 className="tcs-name">{category.name}</h3>
        <div className="tcs-badges">
          <span className="tcs-badge">
            {category.tableType === 'CHILDREN' ? t('table_type_children') : t('table_type_adult')}
          </span>
          {category.eventType === 'NAHOR' && <span className="tcs-badge">{t('dept_nahor')}</span>}
          {dishes.length > 0 && (
            <span className="tcs-badge">{t('tcs_dish_count', { count: dishes.length })}</span>
          )}
          <span className="tcs-badge">{t('hot_appetizer_count')}: {category.hotAppetizerCount ?? 3}</span>
        </div>

        {category.description && <p className="tcs-desc">{category.description}</p>}

        {cats.length > 0 && (
          <section>
            <h4 className="tcs-sub">{t('tcs_categories')}</h4>
            <div className="tcs-chips">
              {cats.map((cat) => <span key={cat} className="tcs-chip">{t(CATEGORY_LABEL_KEY[cat])}</span>)}
            </div>
          </section>
        )}

        {dishes.length > 0 && (
          <section>
            <h4 className="tcs-sub">{t('included_dishes')}</h4>
            <ul className="tcs-dishes">
              {dishes.map((pi) => (
                <li key={pi.id}>
                  <span className="tcs-dish-name">{dishName(pi.menuItem, locale)}</span>
                  <span className="tcs-dish-qty">× {pi.servings ?? 1}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
}

// No backticks inside this string — see styleBlocks.test.ts.
const TCS_CSS = `
.tcs-backdrop {
  position: fixed; inset: 0; z-index: 60;
  background: rgba(var(--lx-k, 0,0,0), 0.62);
  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
  display: flex; align-items: center; justify-content: center;
  padding: 16px;
}
.tcs-dialog {
  width: min(1100px, 100%); max-height: calc(100vh - 32px);
  display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
  background: var(--adm-bg, #0b1512); color: var(--adm-text);
  border: 1px solid var(--adm-line); border-radius: 6px;
  box-shadow: 0 30px 80px rgba(0,0,0,0.35);
  outline: none; overflow: hidden;
}
.tcs-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding: 18px 22px 10px; }
.tcs-eyebrow { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--adm-accent); }
.tcs-title { margin: 4px 0 0; font-size: 24px; font-weight: 800; color: var(--adm-title, var(--adm-text)); }
.tcs-count { margin: 0; font-size: 14px; font-weight: 700; color: rgba(var(--adm-text-rgb), 0.6); font-variant-numeric: tabular-nums; }
.tcs-body { position: relative; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
.tcs-empty { margin: 0; padding: 60px 22px; text-align: center; color: rgba(var(--adm-text-rgb), 0.65); }
.tcs-rail {
  --tcs-card: min(820px, 84%);
  display: flex; gap: 18px; overflow-x: auto; overflow-y: hidden;
  scroll-snap-type: x mandatory; scroll-behavior: smooth;
  padding: 8px calc((100% - var(--tcs-card)) / 2) 14px;
  scrollbar-width: none; min-height: 0;
}
.tcs-rail::-webkit-scrollbar { display: none; }
.tcs-card {
  flex: 0 0 var(--tcs-card); scroll-snap-align: center; min-width: 0;
  display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  background: var(--adm-surface-solid, #fff); border: 1px solid var(--adm-line); border-radius: 6px;
  overflow: hidden; opacity: 0.55; transform: scale(0.96);
  transition: opacity 0.25s, transform 0.25s, box-shadow 0.25s;
  max-height: 62vh;
}
.tcs-card.is-current { opacity: 1; transform: none; box-shadow: 0 14px 40px rgba(var(--adm-accent-rgb), 0.18); border-color: rgba(var(--adm-accent-rgb), 0.45); }
.tcs-media { position: relative; min-height: 300px; background: rgba(var(--adm-accent-rgb), 0.08); }
.tcs-photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.tcs-letter { display: flex; align-items: center; justify-content: center; font-size: 96px; font-weight: 800; color: rgba(var(--adm-accent-rgb), 0.45); }
.tcs-price {
  position: absolute; left: 14px; bottom: 14px;
  background: #facc15; color: #1f1600; border-radius: 4px; padding: 8px 14px;
  display: flex; align-items: baseline; gap: 6px; box-shadow: 0 6px 18px rgba(0,0,0,0.25);
}
.tcs-price strong { font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; }
.tcs-price span { font-size: 13px; font-weight: 600; }
.tcs-thumbs { position: absolute; right: 10px; top: 10px; display: flex; flex-direction: column; gap: 6px; }
.tcs-thumb { width: 48px; height: 38px; padding: 0; border: 2px solid rgba(255,255,255,0.7); border-radius: 3px; overflow: hidden; cursor: pointer; background: #000; opacity: 0.75; }
.tcs-thumb.is-on { border-color: #facc15; opacity: 1; }
.tcs-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tcs-info { padding: 20px 22px; overflow-y: auto; min-width: 0; display: grid; gap: 14px; align-content: start; }
.tcs-name { margin: 0; font-size: 22px; font-weight: 800; color: var(--adm-title, var(--adm-text)); overflow-wrap: anywhere; }
.tcs-badges, .tcs-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tcs-badge { font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: rgba(var(--adm-accent-rgb), 0.12); color: var(--adm-accent); border: 1px solid rgba(var(--adm-accent-rgb), 0.3); }
.tcs-desc { margin: 0; font-size: 14px; line-height: 1.5; color: rgba(var(--adm-text-rgb), 0.8); }
.tcs-sub { margin: 0 0 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(var(--adm-text-rgb), 0.55); }
.tcs-chip { font-size: 12px; padding: 4px 9px; border-radius: 3px; background: rgba(var(--adm-text-rgb), 0.06); border: 1px solid var(--adm-line); color: var(--adm-text); }
.tcs-dishes { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.tcs-dishes li { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-bottom: 1px dashed var(--adm-line); font-size: 14px; }
.tcs-dish-name { min-width: 0; overflow-wrap: anywhere; }
.tcs-dish-qty { flex-shrink: 0; font-weight: 700; color: var(--adm-accent); font-variant-numeric: tabular-nums; }
.tcs-arrow {
  position: absolute; top: calc(50% - 30px); width: 48px; height: 48px; border-radius: 50%;
  border: 1px solid var(--adm-line); background: var(--adm-surface-solid, #fff); color: var(--adm-text);
  font-size: 28px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 6px 18px rgba(0,0,0,0.18); z-index: 2;
}
.tcs-arrow.is-prev { left: 14px; }
.tcs-arrow.is-next { right: 14px; }
.tcs-arrow:disabled { opacity: 0.3; cursor: default; }
.tcs-dots { display: flex; justify-content: center; gap: 4px; padding: 0 16px 6px; flex-wrap: wrap; }
.tcs-dot { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; cursor: pointer; position: relative; }
.tcs-dot::after { content: ''; position: absolute; left: 50%; top: 50%; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 999px; background: rgba(var(--adm-text-rgb), 0.25); transition: width 0.2s, margin 0.2s, background 0.2s; }
.tcs-dot.is-on::after { width: 22px; margin-left: -11px; background: #eab308; }
.tcs-foot { display: flex; justify-content: space-between; gap: 10px; padding: 14px 22px 18px; border-top: 1px solid var(--adm-line); }
.tcs-back, .tcs-book { min-height: 44px; padding: 0 20px; border-radius: 4px; font-size: 15px; font-weight: 700; cursor: pointer; }
.tcs-back { background: transparent; color: var(--adm-text); border: 1px solid var(--adm-line); }
.tcs-book { background: var(--adm-accent); color: var(--adm-accent-ink); border: 0; display: inline-flex; align-items: center; gap: 8px; }
.tcs-book span { font-size: 18px; line-height: 1; }
@media (max-width: 760px) {
  .tcs-backdrop { padding: 0; }
  .tcs-dialog { max-height: 100vh; height: 100%; border-radius: 0; border: 0; }
  .tcs-rail { --tcs-card: 88%; gap: 10px; }
  .tcs-card { grid-template-columns: 1fr; grid-template-rows: 200px minmax(0, 1fr); max-height: none; }
  .tcs-media { min-height: 0; }
  .tcs-arrow { display: none; }
  .tcs-title { font-size: 20px; }
  .tcs-foot { padding: 12px 14px 14px; }
  .tcs-back, .tcs-book { flex: 1; justify-content: center; padding: 0 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .tcs-rail { scroll-behavior: auto; }
  .tcs-card { transition: none; }
}
`;
