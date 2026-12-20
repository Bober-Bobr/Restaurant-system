import { useCallback, useDeferredValue, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { companyNoteService, type Note, type NoteKind } from '../services/companyNote.service';
import { formatMoney, formatSom, formatUsd, hasUsd, subtractMoney, type Money } from '../utils/ledgerMoney';
import { NoteEditor } from './NoteEditor';
import { categoryTotals, dayKey, groupNotes, headline, monthTotals, progress, startNote } from './noteModel';
import { dayShort, monthName, useT, type StringKey, type T } from './strings';
import { useCategories, useNoteList, useNotesChanged, useSummary } from './useNotes';
import { useRestaurants } from './useRestaurants';

const KINDS: { kind: NoteKind | ''; key: StringKey }[] = [
  { kind: '', key: 'all' }, { kind: 'INCOME', key: 'incomes' }, { kind: 'EXPENSE', key: 'expenses' }, { kind: 'NOTE', key: 'plain_notes' },
];
const NEW: { kind: NoteKind; key: StringKey }[] = [
  { kind: 'EXPENSE', key: 'new_expense' }, { kind: 'INCOME', key: 'new_income' }, { kind: 'NOTE', key: 'new_note' },
];

/**
 * The notes: a list, and one of them open.
 *
 * On a computer they stand side by side. On a phone the open note covers the
 * list, which stays where it was underneath, so going back lands on the same row.
 */
export default function NotesPage() {
  const { t, locale } = useT();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const today = dayKey(new Date());

  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 300);
  const [kind, setKind] = useState<NoteKind | ''>('');
  const [categoryId, setCategoryId] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [deleted, setDeleted] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [adding, setAdding] = useState(false);
  const [undo, setUndo] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const list = useNoteList({
    q: q || undefined, kind: kind || undefined, categoryId: categoryId || undefined,
    restaurantId: restaurantId || undefined, deleted: deleted || undefined,
  });
  const categories = useCategories();
  const places = useRestaurants();
  const changed = useNotesChanged();
  const notes = useDeferredValue(list.data?.pages.flatMap((page) => page.notes) ?? []);
  const groups = deleted ? (notes.length ? [{ key: '', notes }] : []) : groupNotes(notes, today);
  const nameOf = (all: { id: string; name: string }[] | undefined, one: string | null) => all?.find((row) => row.id === one)?.name;
  const filtered = !!(q || kind || categoryId || restaurantId);

  const open = (noteId: string, state?: object) => navigate(`/notes/${noteId}`, { state: { fromList: true, ...state }, replace: !!id });
  const write = (newKind: NoteKind) => { setAdding(false); setDeleted(false); open(startNote(), { isNew: true, kind: newKind }); };
  // Back, not a new address, when the list is what this note was opened from:
  // otherwise the phone's own back button would walk through every note again.
  const fromList = !!(location.state as { fromList?: boolean } | null)?.fromList;
  const close = useCallback(() => { if (fromList) navigate(-1); else navigate('/notes', { replace: true }); }, [fromList, navigate]);

  const attempt = async (work: () => Promise<unknown>) => {
    setFailed(false);
    try { await work(); await changed(); } catch { setFailed(true); }
  };

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 7000);
    return () => clearTimeout(timer);
  }, [undo]);

  // The list behind an open note must not scroll under the finger on a phone.
  useEffect(() => {
    document.body.classList.toggle('co-note-open', !!id);
    return () => document.body.classList.remove('co-note-open');
  }, [id]);

  return (
    <div className="co-notes">
      <div className="co-stack co-list">
        <Totals t={t} locale={locale} thisMonth={today.slice(0, 7)} categoryName={(one) => nameOf(categories.data, one) ?? t('no_category')} />

        <div className="co-search">
          <label className="co-find">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input type="search" className="adm-input" placeholder={t('search')} aria-label={t('search')} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button type="button" className="co-chip" aria-expanded={showFilters} aria-pressed={!!(categoryId || restaurantId || deleted)}
            onClick={() => setShowFilters((on) => !on)}>{t('filters')}</button>
        </div>
        {!deleted && (
          <div className="co-chips">
            {KINDS.map((one) => (
              <button key={one.kind} type="button" className="co-chip" aria-pressed={kind === one.kind} onClick={() => setKind(one.kind)}>{t(one.key)}</button>
            ))}
          </div>
        )}
        {showFilters && (
          <div className="co-filters">
            <select className="adm-input" aria-label={t('category')} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">{t('any_category')}</option>
              {categories.data?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            </select>
            <select className="adm-input" aria-label={t('restaurant')} value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)}>
              <option value="">{t('all_restaurants')}</option>
              {places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            </select>
            <button type="button" className="co-chip" aria-pressed={deleted}
              onClick={() => { setDeleted((on) => !on); setKind(''); if (id) close(); }}>{t('deleted_notes')}</button>
          </div>
        )}

        {failed && <p className="co-error" role="alert">{t('action_failed')}</p>}
        {list.isError && <p className="co-error" role="alert">{t('load_failed')} <button type="button" className="co-link" onClick={() => void list.refetch()}>{t('retry')}</button></p>}
        {list.isPending && <p className="co-quiet">{t('loading')}</p>}
        {list.data && notes.length === 0 && (
          <div className="co-quiet">
            <span className="co-mark" aria-hidden="true"><KindIcon kind="NOTE" /></span>
            <p>{t(deleted ? 'deleted_empty' : filtered ? 'none_match' : 'empty')}</p>
          </div>
        )}

        {groups.map((group) => (
          <section key={group.key}>
            {group.key && <h2 className="co-group">{/^\d/.test(group.key) ? monthName(group.key, locale) : t(group.key as StringKey)}</h2>}
            <ul className="co-plain co-rows">
              {group.notes.map((note) => (
                <li key={note.id}>
                  {deleted ? (
                    <div className="co-row">
                      <RowText note={note} t={t} date={dayShort(note.entryDate, locale, today.slice(0, 4))} place={nameOf(places, note.restaurantId)} category={nameOf(categories.data, note.categoryId)} />
                      <div className="co-row-actions">
                        <button type="button" className="co-link" onClick={() => void attempt(() => companyNoteService.restore(note.id))}>{t('restore')}</button>
                        <button type="button" className="co-link is-danger"
                          onClick={() => { if (window.confirm(t('confirm_forever'))) void attempt(() => companyNoteService.destroy(note.id)); }}>{t('delete_forever')}</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="co-row" aria-current={note.id === id ? 'true' : undefined} onClick={() => open(note.id)}>
                      <RowText note={note} t={t} place={nameOf(places, note.restaurantId)} category={nameOf(categories.data, note.categoryId)}
                        // Under "Today" and "Yesterday" the date is already said.
                        date={group.key === 'today' || group.key === 'yesterday' ? undefined : dayShort(note.entryDate, locale, today.slice(0, 4))} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {list.hasNextPage && (
          <button type="button" className="adm-btn-ghost co-wide" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {t(list.isFetchingNextPage ? 'loading' : 'load_more')}
          </button>
        )}
      </div>

      <div className={`co-open${id ? ' is-open' : ''}`}>
        {id ? (
          <NoteEditor
            key={id} id={id} today={today} places={places}
            isNew={!!(location.state as { isNew?: boolean } | null)?.isNew}
            kind={(location.state as { kind?: NoteKind } | null)?.kind ?? 'NOTE'}
            onClose={close}
            onDeleted={(real) => { close(); if (real) { setUndo(id); void changed(); } }}
          />
        ) : (
          <div className="co-quiet">
            <span className="co-mark" aria-hidden="true"><KindIcon kind="NOTE" /></span>
            <p>{t('pick_note')}</p>
          </div>
        )}
      </div>

      <div className={`co-add${id ? ' is-behind' : ''}`}>
        {adding && (
          <div className="co-add-menu">
            {NEW.map((one) => (
              <button key={one.kind} type="button" onClick={() => write(one.kind)}>
                <span className={`co-mark is-${one.kind.toLowerCase()}`} aria-hidden="true"><KindIcon kind={one.kind} /></span>{t(one.key)}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="co-fab" aria-expanded={adding} aria-label={t('add')} onClick={() => setAdding((on) => !on)}>
          <span aria-hidden="true">{adding ? '×' : '+'}</span>
        </button>
      </div>

      {undo && (
        <div className="co-toast" role="status">
          {t('deleted')}
          <button type="button" className="co-link" onClick={() => { const back = undo; setUndo(null); void attempt(() => companyNoteService.restore(back)); }}>{t('undo')}</button>
        </div>
      )}
    </div>
  );
}

/** In, out, or just a page: the direction says it, so colour is never alone. */
function KindIcon({ kind }: { kind: NoteKind }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      {kind === 'INCOME' ? <><path d="M17 7 7 17" /><path d="M15 17H7V9" /></>
        : kind === 'EXPENSE' ? <><path d="M7 17 17 7" /><path d="M9 7h8v8" /></>
        : <><path d="M6 4h12v16H6z" /><path d="M9 9h6" /><path d="M9 13h4" /></>}
    </svg>
  );
}

function RowText({ note, category, place, date, t }: { note: Note; category?: string; place?: string; date?: string; t: T }) {
  const money: Money = { sum: note.amountSum, usdCents: note.amountUsdCents };
  const done = progress(note.checklist);
  const sign = note.kind === 'INCOME' ? '+' : '−';
  return (
    <>
      <span className={`co-mark is-${note.kind.toLowerCase()}`} aria-hidden="true"><KindIcon kind={note.kind} /></span>
      <span className="co-line">
        <strong className="co-clip">{note.pinned && '📌 '}{headline(note) || t(note.kind === 'INCOME' ? 'income' : note.kind === 'EXPENSE' ? 'expense' : 'untitled')}</strong>
        {note.kind !== 'NOTE' && (
          <strong className={`co-num ${note.kind === 'INCOME' ? 'co-income' : 'co-expense'}`}>
            {(money.sum > 0 || !hasUsd(money)) && <span>{sign}{formatSom(money.sum)}</span>}
            {hasUsd(money) && <span>{sign}{formatUsd(money.usdCents)}</span>}
          </strong>
        )}
      </span>
      <span className="co-hint co-clip">
        {[date, category, place, done && `☑ ${done}`, note.title.trim() && note.body.trim().split('\n')[0]].filter(Boolean).join(' · ')}
      </span>
    </>
  );
}

/** One month's income, expenses and what is left, each in its own currency. */
function Totals({ t, locale, thisMonth, categoryName }: {
  t: T; locale: 'en' | 'ru' | 'uz'; thisMonth: string; categoryName: (id: string | null) => string;
}) {
  const summary = useSummary();
  const [month, setMonth] = useState(thisMonth);
  const [openDetails, setOpenDetails] = useState(false);
  const rows = summary.data ?? [];
  const { income, expense } = monthTotals(rows, month);
  const balance = subtractMoney(income, expense);
  const step = (by: number) => {
    const [year, no] = month.split('-').map(Number);
    setMonth(dayKey(new Date(year, no - 1 + by, 1)).slice(0, 7));
  };
  // Both in so'm, so the two can share a bar; the dollars never join them.
  const turnover = income.sum + expense.sum;
  const figure = (key: StringKey, money: Money, tone: string) => (
    <div className={`co-figure is-${key}`}>
      <span className="co-hint">{t(key)}</span>
      <strong className={tone}>{formatSom(money.sum)}</strong>
      {hasUsd(money) && <strong className={key === 'balance' ? (money.usdCents < 0 ? 'co-loss' : 'co-income') : tone}>{formatUsd(money.usdCents)}</strong>}
    </div>
  );
  return (
    <section className="adm-card co-panel co-totals">
      <div className="co-month">
        <button type="button" className="co-icon" aria-label={t('month_before')} onClick={() => step(-1)}>‹</button>
        <strong aria-live="polite">{monthName(month, locale)}</strong>
        <button type="button" className="co-icon" aria-label={t('month_after')} onClick={() => step(1)}>›</button>
      </div>
      <div className="co-figures">
        {figure('balance', balance, balance.sum < 0 ? 'co-loss' : 'co-plain-ink')}
        {figure('incomes', income, 'co-income')}
        {figure('expenses', expense, 'co-expense')}
      </div>
      {turnover > 0 && (
        <div className="co-ratio" aria-hidden="true">
          {income.sum > 0 && <i className="is-income" style={{ flexGrow: income.sum }} />}
          {expense.sum > 0 && <i className="is-expense" style={{ flexGrow: expense.sum }} />}
        </div>
      )}
      <button type="button" className="co-link" aria-expanded={openDetails} onClick={() => setOpenDetails((on) => !on)}>
        {t('by_category')} {openDetails ? '▴' : '▾'}
      </button>
      {openDetails && (['EXPENSE', 'INCOME'] as const).map((kind) => {
        const parts = categoryTotals(rows, month, kind);
        const highest = Math.max(1, ...parts.map((one) => one.money.sum));
        return parts.length > 0 && (
          <div key={kind} className="co-cats">
            <h3 className="co-group">{t(kind === 'INCOME' ? 'incomes' : 'expenses')}</h3>
            {parts.map((one) => (
              <div key={one.categoryId ?? ''}>
                <div className="co-line"><span className="co-clip">{categoryName(one.categoryId)}</span><strong className="co-num">{formatMoney(one.money)}</strong></div>
                <div className="co-meter" aria-hidden="true"><i className={kind === 'INCOME' ? 'is-income' : 'is-expense'} style={{ width: `${(one.money.sum / highest) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        );
      })}
      {openDetails && !rows.some((row) => row.month === month) && <p className="co-hint">{t('no_money')}</p>}
    </section>
  );
}

function useDebounced(value: string, delay: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
