import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tableCategoryService } from '../services/tableCategory.service';
import type { TableCategory, TableCategoryPackageItem } from '../types/domain';
import { formatSum } from '../utils/currency';
import { CATEGORY_LABEL_KEY, CATEGORY_ORDER, type MenuCategory } from '../utils/menuCategories';
import { dishDescription, dishName } from '../utils/menuI18n';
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

/** A package's dishes grouped by course, in the menu's own category order. */
export function groupPackageDishes(items: TableCategoryPackageItem[]): { category: MenuCategory | null; items: TableCategoryPackageItem[] }[] {
  const groups = new Map<MenuCategory | null, TableCategoryPackageItem[]>();
  for (const item of items) {
    const cat = (item.menuItem.category && item.menuItem.category in CATEGORY_LABEL_KEY ? item.menuItem.category : null) as MenuCategory | null;
    const list = groups.get(cat) ?? [];
    list.push(item);
    groups.set(cat, list);
  }
  const rank = (cat: MenuCategory | null) => (cat === null ? Infinity : CATEGORY_ORDER.indexOf(cat) === -1 ? 9999 : CATEGORY_ORDER.indexOf(cat));
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([category, list]) => ({ category, items: list }));
}

/** The per-person rate after the package's own discount, floored at zero. */
export function discountedRate(category: Pick<TableCategory, 'ratePerPerson' | 'discountPercent'>): number | null {
  const pct = Math.min(100, Math.max(0, category.discountPercent ?? 0));
  if (!pct) return null;
  return Math.max(0, Math.round(category.ratePerPerson * (1 - pct / 100)));
}

function Slide({ category, t, locale, current }: { category: TableCategory; t: T; locale: Locale; current: boolean }) {
  const photos = tableCategoryPhotos(category);
  const [shown, setShown] = useState(0);
  const cover = photos[Math.min(shown, photos.length - 1)];
  const cats = parseCats(category.includedCategories);
  const dishes = category.packageItems ?? [];
  const groups = groupPackageDishes(dishes);
  const servings = dishes.reduce((sum, pi) => sum + (pi.servings ?? 1), 0);
  const discounted = discountedRate(category);

  const facts: { label: string; value: string; strong?: boolean }[] = [
    { label: t('price_per_person'), value: formatSum(category.ratePerPerson), strong: true },
    ...(discounted !== null ? [
      { label: t('discount'), value: `−${category.discountPercent}%` },
      { label: t('discounted_price'), value: formatSum(discounted), strong: true },
    ] : []),
    { label: t('table_type'), value: category.tableType === 'CHILDREN' ? t('table_type_children') : t('table_type_adult') },
    { label: t('table_event_type'), value: category.eventType === 'NAHOR' ? t('table_event_nahor') : t('table_event_events') },
    { label: t('hot_appetizer_count'), value: String(category.hotAppetizerCount ?? 3) },
    { label: t('tcs_dishes_in_package'), value: String(dishes.length) },
    { label: t('tcs_total_servings'), value: String(servings) },
  ];

  return (
    <article data-slide className={`tcs-card${current ? ' is-current' : ''}`} aria-label={category.name}>
      <div className="tcs-media">
        <div className="tcs-stage">
          {cover ? (
            <img {...thumbProps(getPhotoUrl(cover), 1024, true)} alt="" className="tcs-photo" />
          ) : (
            <div className="tcs-photo tcs-letter" aria-hidden="true">{category.name.trim().charAt(0).toUpperCase()}</div>
          )}
          <div className="tcs-price">
            {discounted !== null && <s>{formatSum(category.ratePerPerson)}</s>}
            <strong>{formatSum(discounted ?? category.ratePerPerson)}</strong>
            <span>/ {t('person')}</span>
          </div>
          {photos.length > 1 && <span className="tcs-photo-count">{shown + 1} / {photos.length}</span>}
        </div>
        {photos.length > 1 && (
          <div className="tcs-thumbs">
            {photos.map((url, i) => (
              <button key={url + i} type="button" className={`tcs-thumb${i === shown ? ' is-on' : ''}`}
                onClick={() => setShown(i)} aria-label={`${i + 1} / ${photos.length}`}>
                <img {...thumbProps(getPhotoUrl(url), 160)} alt="" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="tcs-info">
        <h3 className="tcs-name">{category.name}</h3>
        {category.description && <p className="tcs-desc">{category.description}</p>}

        <dl className="tcs-facts">
          {facts.map((fact) => (
            <div key={fact.label} className={`tcs-fact${fact.strong ? ' is-strong' : ''}`}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>

        {cats.length > 0 && (
          <section>
            <h4 className="tcs-sub">{t('tcs_categories')}</h4>
            <div className="tcs-chips">
              {cats.map((cat) => <span key={cat} className="tcs-chip">{t(CATEGORY_LABEL_KEY[cat])}</span>)}
            </div>
          </section>
        )}

        <section>
          <h4 className="tcs-sub">{t('included_dishes')}</h4>
          {dishes.length === 0 ? (
            <p className="tcs-none">{t('tcs_no_dishes')}</p>
          ) : groups.map((group) => (
            <div key={group.category ?? 'other'} className="tcs-group">
              <p className="tcs-group-head">
                {group.category ? t(CATEGORY_LABEL_KEY[group.category]) : t('tcs_other')}
                <span>{group.items.length}</span>
              </p>
              <ul className="tcs-dishes">
                {group.items.map((pi) => {
                  const desc = dishDescription(pi.menuItem, locale);
                  const name = dishName(pi.menuItem, locale);
                  return (
                    <li key={pi.id}>
                      {pi.menuItem.photoUrl ? (
                        <img {...thumbProps(getPhotoUrl(pi.menuItem.photoUrl), 64)} alt="" className="tcs-dish-photo" />
                      ) : (
                        <span className="tcs-dish-photo tcs-dish-letter" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>
                      )}
                      <div className="tcs-dish-body">
                        <p className="tcs-dish-name">
                          {name}
                          {pi.menuItem.isBestseller && <span className="tcs-hit">{t('bestseller')}</span>}
                        </p>
                        {desc && <p className="tcs-dish-desc">{desc}</p>}
                        {pi.menuItem.priceCents > 0 && <p className="tcs-dish-price">{formatSum(pi.menuItem.priceCents)}</p>}
                      </div>
                      <span className="tcs-dish-qty" title={t('servings_per_table')}>× {pi.servings ?? 1}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </article>
  );
}

// No backticks inside this string — see styleBlocks.test.ts.
const TCS_CSS = `
.tcs-backdrop {
  position: fixed; inset: 0; z-index: 60;
  background: rgba(var(--lx-k, 0,0,0), 0.66);
  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
  display: flex; align-items: center; justify-content: center;
  padding: 12px;
}
.tcs-dialog {
  width: min(1680px, 100%); height: calc(100vh - 24px);
  display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
  background: var(--adm-bg, #0b1512); color: var(--adm-text);
  border: 1px solid var(--adm-line); border-radius: 8px;
  box-shadow: 0 30px 80px rgba(0,0,0,0.35);
  outline: none; overflow: hidden;
}
.tcs-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding: 14px 26px 8px; }
.tcs-eyebrow { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--adm-accent); }
.tcs-title { margin: 4px 0 0; font-size: 28px; font-weight: 800; color: var(--adm-title, var(--adm-text)); }
.tcs-count { margin: 0; font-size: 16px; font-weight: 700; color: rgba(var(--adm-text-rgb), 0.6); font-variant-numeric: tabular-nums; }
.tcs-body { position: relative; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
.tcs-empty { margin: 0; padding: 60px 22px; text-align: center; color: rgba(var(--adm-text-rgb), 0.65); }
.tcs-rail {
  /* In viewport units, not %: a percentage flex-basis resolves against the
     rail's content box, which the centring padding has already narrowed. */
  --tcs-card: min(1440px, calc(100vw - 150px));
  display: flex; gap: 22px; overflow-x: auto; overflow-y: hidden;
  scroll-snap-type: x mandatory; scroll-behavior: smooth;
  padding: 6px calc((100% - var(--tcs-card)) / 2) 12px;
  scrollbar-width: none; min-height: 0;
}
.tcs-rail::-webkit-scrollbar { display: none; }
.tcs-card {
  flex: 0 0 var(--tcs-card); scroll-snap-align: center; min-width: 0; height: 100%;
  display: grid; grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  background: var(--adm-surface-solid, #fff); border: 1px solid var(--adm-line); border-radius: 8px;
  overflow: hidden; opacity: 0.5; transform: scale(0.97);
  transition: opacity 0.25s, transform 0.25s, box-shadow 0.25s;
}
.tcs-card.is-current { opacity: 1; transform: none; box-shadow: 0 16px 44px rgba(var(--adm-accent-rgb), 0.2); border-color: rgba(var(--adm-accent-rgb), 0.45); }
.tcs-media { display: grid; grid-template-rows: minmax(0, 1fr) auto; min-height: 0; background: rgba(var(--adm-accent-rgb), 0.08); }
.tcs-stage { position: relative; min-height: 0; }
.tcs-photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.tcs-letter { display: flex; align-items: center; justify-content: center; font-size: 140px; font-weight: 800; color: rgba(var(--adm-accent-rgb), 0.45); }
.tcs-price {
  position: absolute; left: 18px; bottom: 18px;
  background: #facc15; color: #1f1600; border-radius: 6px; padding: 10px 18px;
  display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; box-shadow: 0 6px 18px rgba(0,0,0,0.25);
}
.tcs-price s { font-size: 15px; opacity: 0.65; }
.tcs-price strong { font-size: 30px; font-weight: 800; font-variant-numeric: tabular-nums; }
.tcs-price span { font-size: 15px; font-weight: 600; }
.tcs-photo-count { position: absolute; right: 14px; top: 14px; padding: 4px 10px; border-radius: 999px; background: rgba(0,0,0,0.55); color: #fff; font-size: 13px; font-weight: 700; }
.tcs-thumbs { display: flex; gap: 8px; padding: 10px; overflow-x: auto; scrollbar-width: thin; }
.tcs-thumb { flex: 0 0 auto; width: 84px; height: 62px; padding: 0; border: 2px solid transparent; border-radius: 4px; overflow: hidden; cursor: pointer; background: #000; opacity: 0.7; }
.tcs-thumb.is-on { border-color: #eab308; opacity: 1; }
.tcs-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.tcs-info { padding: 26px 30px; overflow-y: auto; min-width: 0; display: grid; gap: 20px; align-content: start; }
.tcs-name { margin: 0; font-size: 32px; font-weight: 800; line-height: 1.15; color: var(--adm-title, var(--adm-text)); overflow-wrap: anywhere; }
.tcs-desc { margin: 0; font-size: 16px; line-height: 1.55; color: rgba(var(--adm-text-rgb), 0.82); white-space: pre-line; }
.tcs-facts { margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.tcs-fact { margin: 0; padding: 12px 14px; border-radius: 6px; background: rgba(var(--adm-text-rgb), 0.04); border: 1px solid var(--adm-line); min-width: 0; }
.tcs-fact dt { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(var(--adm-text-rgb), 0.55); }
.tcs-fact dd { margin: 4px 0 0; font-size: 17px; font-weight: 700; overflow-wrap: anywhere; }
.tcs-fact.is-strong { background: rgba(250, 204, 21, 0.16); border-color: rgba(234, 179, 8, 0.5); }
.tcs-fact.is-strong dd { font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
.tcs-sub { margin: 0 0 10px; font-size: 12px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(var(--adm-text-rgb), 0.55); }
.tcs-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tcs-chip { font-size: 13px; padding: 5px 10px; border-radius: 4px; background: rgba(var(--adm-text-rgb), 0.06); border: 1px solid var(--adm-line); color: var(--adm-text); }
.tcs-none { margin: 0; color: rgba(var(--adm-text-rgb), 0.6); font-size: 14px; }
.tcs-group + .tcs-group { margin-top: 14px; }
.tcs-group-head { margin: 0 0 4px; display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 800; color: var(--adm-accent); }
.tcs-group-head span { font-size: 12px; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: rgba(var(--adm-accent-rgb), 0.12); }
.tcs-dishes { list-style: none; margin: 0; padding: 0; }
.tcs-dishes li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px dashed var(--adm-line); }
.tcs-dish-photo { flex: 0 0 auto; width: 56px; height: 56px; border-radius: 6px; object-fit: cover; }
.tcs-dish-letter { display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 800; background: rgba(var(--adm-accent-rgb), 0.12); color: var(--adm-accent); }
.tcs-dish-body { flex: 1; min-width: 0; }
.tcs-dish-name { margin: 0; font-size: 15px; font-weight: 700; overflow-wrap: anywhere; }
.tcs-hit { margin-left: 8px; font-size: 11px; font-weight: 800; padding: 1px 7px; border-radius: 999px; background: #facc15; color: #1f1600; vertical-align: 2px; }
.tcs-dish-desc { margin: 2px 0 0; font-size: 13px; line-height: 1.4; color: rgba(var(--adm-text-rgb), 0.68); }
.tcs-dish-price { margin: 2px 0 0; font-size: 13px; font-weight: 600; color: rgba(var(--adm-text-rgb), 0.6); font-variant-numeric: tabular-nums; }
.tcs-dish-qty { flex-shrink: 0; font-size: 17px; font-weight: 800; color: var(--adm-accent); font-variant-numeric: tabular-nums; }
.tcs-arrow {
  position: absolute; top: calc(50% - 34px); width: 56px; height: 56px; border-radius: 50%;
  border: 1px solid var(--adm-line); background: var(--adm-surface-solid, #fff); color: var(--adm-text);
  font-size: 32px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 6px 18px rgba(0,0,0,0.18); z-index: 2;
}
.tcs-arrow.is-prev { left: 14px; }
.tcs-arrow.is-next { right: 14px; }
.tcs-arrow:disabled { opacity: 0.3; cursor: default; }
.tcs-dots { display: flex; justify-content: center; gap: 4px; padding: 0 16px 6px; flex-wrap: wrap; }
.tcs-dot { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; cursor: pointer; position: relative; }
.tcs-dot::after { content: ''; position: absolute; left: 50%; top: 50%; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 999px; background: rgba(var(--adm-text-rgb), 0.25); transition: width 0.2s, margin 0.2s, background 0.2s; }
.tcs-dot.is-on::after { width: 22px; margin-left: -11px; background: #eab308; }
.tcs-foot { display: flex; justify-content: space-between; gap: 10px; padding: 14px 26px 18px; border-top: 1px solid var(--adm-line); }
.tcs-back, .tcs-book { min-height: 48px; padding: 0 24px; border-radius: 4px; font-size: 16px; font-weight: 700; cursor: pointer; }
.tcs-back { background: transparent; color: var(--adm-text); border: 1px solid var(--adm-line); }
.tcs-book { background: var(--adm-accent); color: var(--adm-accent-ink); border: 0; display: inline-flex; align-items: center; gap: 8px; }
.tcs-book span { font-size: 18px; line-height: 1; }
@media (max-width: 900px) {
  .tcs-backdrop { padding: 0; }
  .tcs-dialog { height: 100%; border-radius: 0; border: 0; }
  .tcs-rail { --tcs-card: calc(100vw - 36px); gap: 10px; }
  .tcs-card { grid-template-columns: 1fr; grid-template-rows: none; display: block; overflow-y: auto; }
  .tcs-media { display: block; }
  .tcs-stage { height: 280px; }
  .tcs-info { overflow: visible; padding: 18px 16px 22px; }
  .tcs-name { font-size: 24px; }
  .tcs-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tcs-arrow { display: none; }
  .tcs-head { padding: 14px 16px 8px; }
  .tcs-title { font-size: 22px; }
  .tcs-foot { padding: 12px 14px 14px; }
  .tcs-back, .tcs-book { flex: 1; justify-content: center; padding: 0 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .tcs-rail { scroll-behavior: auto; }
  .tcs-card { transition: none; }
}
`;
