import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { MoneyInput } from '../components/ui/MoneyInput';
import { useAutosave } from '../hooks/useAutosave';
import { companyNoteService, type Note, type NoteKind } from '../services/companyNote.service';
import {
  blankForm, dropDraft, formOf, inputOf, isBlank, newId, progress, readDraft, saveDraft, type NoteForm,
} from './noteModel';
import { SUGGESTED, useT, type StringKey } from './strings';
import { useCategories, useNoteSaved } from './useNotes';

type Place = { id: string; name: string };
type Props = {
  id: string; today: string; places: Place[];
  /** Just started here: there is nothing on the server to ask for. */
  isNew: boolean; kind: NoteKind;
  onClose: () => void;
  /** `real` is false for a note that never reached the server. */
  onDeleted: (real: boolean) => void;
};

/**
 * Finds the note, then hands it to the form.
 *
 * A reload of a note that was never saved finds nothing on the server, and may
 * still find its text on this device.
 */
export function NoteEditor(props: Props) {
  const { id, isNew, kind, today, onClose } = props;
  const { t } = useT();
  const [fresh] = useState(isNew);
  const query = useQuery<Note | null>({
    queryKey: ['co-note', id],
    queryFn: async () => {
      try { return await companyNoteService.get(id); } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 404) return null;
        throw error;
      }
    },
    enabled: !fresh,
  });

  // Which version the form on screen was opened with. A newer one from the
  // server (the other device) replaces the form, but never over unsent text, and
  // never because of this form's own save.
  const own = useRef<string | null>(null);
  const busy = useRef(false);
  const arrived = query.data?.updatedAt ?? null;
  const [shown, setShown] = useState<string | null>(arrived);
  useEffect(() => {
    if (arrived && arrived !== shown && arrived !== own.current && !busy.current) setShown(arrived);
  }, [arrived, shown]);

  if (!fresh && query.isPending) return <p className="co-quiet">{t('loading')}</p>;
  if (!fresh && query.isError) {
    return <p className="co-error" role="alert">{t('load_failed')} <button type="button" className="co-link" onClick={() => void query.refetch()}>{t('retry')}</button></p>;
  }
  const note = fresh ? null : query.data ?? null;
  const draft = readDraft(id, note?.updatedAt ?? null);
  if (!fresh && !note && !draft) {
    return <p className="co-quiet">{t('not_found')} <button type="button" className="co-link" onClick={onClose}>{t('back')}</button></p>;
  }
  if (note?.deletedAt) return <p className="co-quiet">{t('not_found')} <button type="button" className="co-link" onClick={onClose}>{t('back')}</button></p>;
  return (
    <Form
      {...props} key={shown ?? 'new'} version={note?.updatedAt ?? null}
      initial={note ? formOf(note) : blankForm(kind, today)} draft={draft}
      onSaved={(version) => { own.current = version; }} onBusy={(on) => { busy.current = on; }}
    />
  );
}

const KINDS: { kind: NoteKind; key: StringKey }[] = [
  { kind: 'NOTE', key: 'note' }, { kind: 'INCOME', key: 'income' }, { kind: 'EXPENSE', key: 'expense' },
];

function Form({ id, places, version, initial, draft, onSaved, onBusy, onClose, onDeleted }: Props & {
  version: string | null; initial: NoteForm; draft: NoteForm | null;
  onSaved: (version: string) => void; onBusy: (on: boolean) => void;
}) {
  const { t } = useT();
  const client = useQueryClient();
  const noteSaved = useNoteSaved();
  const [form, setForm] = useState(initial);
  // Put in AFTER the first render, so autosave sees it as a change and sends it.
  useEffect(() => { if (draft) setForm(draft); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<NoteForm>) => setForm((was) => ({ ...was, ...patch }));

  const base = useRef(version);
  const current = useRef(form);
  current.current = form;

  const save = async (input: ReturnType<typeof inputOf>) => {
    const saved = await companyNoteService.save(id, input);
    base.current = saved.updatedAt;
    onSaved(saved.updatedAt);
    noteSaved(saved);
    // Whatever was typed while this was on its way is still unsent.
    if (JSON.stringify(inputOf(current.current)) === JSON.stringify(input)) dropDraft(id);
    else saveDraft(id, current.current, saved.updatedAt);
  };
  const input = useMemo(() => inputOf(form), [form]);
  // A new note is sent only once there is something in it. One already saved may
  // be emptied: that is an edit like any other.
  const worth = base.current !== null || !isBlank(form);
  const { state, retry } = useAutosave({ value: input, save, enabled: worth });

  const dirty = JSON.stringify(input) !== JSON.stringify(inputOf(initial));
  useEffect(() => { if (worth && dirty) saveDraft(id, form, base.current); }, [form]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onBusy(state === 'dirty' || state === 'saving' || state === 'error'); }, [state, onBusy]);

  const remove = useMutation({
    mutationFn: async () => {
      // Sent first, so what Undo brings back is the note as it was on screen.
      if (!isBlank(form) || base.current !== null) {
        await companyNoteService.save(id, inputOf(form));
        await companyNoteService.trash(id);
        return true;
      }
      return false;
    },
    onSuccess: (real) => {
      dropDraft(id);
      client.removeQueries({ queryKey: ['co-note', id] });
      onDeleted(real);
    },
  });

  const status: StringKey | null = state === 'saving' ? 'saving' : state === 'saved' ? 'saved'
    : state === 'dirty' && worth ? 'unsaved' : null;
  const money = form.kind !== 'NOTE';

  return (
    <div className={`co-editor is-${form.kind.toLowerCase()}`}>
      <div className="co-editor-bar">
        <button type="button" className="co-link co-back" onClick={onClose}>‹ {t('back')}</button>
        <span className="co-hint co-status" role="status" aria-live="polite">{status && t(status)}</span>
        <button type="button" className="co-icon" aria-pressed={form.pinned} aria-label={t(form.pinned ? 'unpin' : 'pin')} onClick={() => set({ pinned: !form.pinned })}>📌</button>
        <button type="button" className="co-link is-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>{t('delete')}</button>
      </div>
      {state === 'error' && (
        <p className="co-error" role="alert">{t('not_saved')} <button type="button" className="co-link" onClick={retry}>{t('retry')}</button></p>
      )}
      {remove.isError && <p className="co-error" role="alert">{t('action_failed')}</p>}

      <div className="co-seg" role="group">
        {KINDS.map((one) => (
          <button key={one.kind} type="button" aria-pressed={form.kind === one.kind} onClick={() => set({ kind: one.kind })}>{t(one.key)}</button>
        ))}
      </div>

      {money && (
        <div className="co-pair">
          <label className="co-field">{t('amount_sum')}
            <MoneyInput className="adm-input co-amount" placeholder="0" value={form.sumText} onChange={(sumText) => set({ sumText: sumText.slice(0, 17) })} />
          </label>
          <label className="co-field">{t('amount_usd')}
            <input className="adm-input co-amount" inputMode="decimal" placeholder="0.00" maxLength={13} value={form.usdText}
              onChange={(e) => set({ usdText: e.target.value.replace(/[^\d.,]/g, '') })} />
          </label>
        </div>
      )}

      <div className="co-paper">
      <input className="co-title" placeholder={t('title')} aria-label={t('title')} maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} />
      <Growing className="co-body" placeholder={t('text')} label={t('text')} maxLength={20_000} value={form.body} onChange={(body) => set({ body })} />

      <Checklist items={form.checklist} onChange={(checklist) => set({ checklist })} />
      </div>

      <div className="co-pair">
        <label className="co-field">{t('date')}
          {/* An emptied date field keeps the day it had: a note always has one. */}
          <input type="date" className="adm-input" value={form.entryDate} onChange={(e) => { if (e.target.value) set({ entryDate: e.target.value }); }} />
        </label>
        <CategoryField kind={form.kind} value={form.categoryId} onChange={(categoryId) => set({ categoryId })} />
      </div>
      <label className="co-field">{t('restaurant')}
        <select className="adm-input" value={form.restaurantId ?? ''} onChange={(e) => set({ restaurantId: e.target.value || null })}>
          <option value="">{t('no_restaurant')}</option>
          {places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      </label>
    </div>
  );
}

const WRITE = '+new';

/** The author's own categories, then suggestions: choosing one of those makes it theirs. */
function CategoryField({ kind, value, onChange }: { kind: NoteKind; value: string | null; onChange: (id: string | null) => void }) {
  const { t } = useT();
  const client = useQueryClient();
  const categories = useCategories();
  const [typing, setTyping] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: companyNoteService.addCategory,
    onSuccess: async (made) => {
      await client.invalidateQueries({ queryKey: ['co-categories'] });
      setTyping(null);
      onChange(made.id);
    },
  });
  const have = new Set(categories.data?.map((one) => one.name.toLowerCase()));
  const ideas = SUGGESTED[kind].map((key) => t(key)).filter((name) => !have.has(name.toLowerCase()));

  return (
    <div className="co-field">
      <span id="co-cat">{t('category')}</span>
      {typing === null ? (
        <select className="adm-input" aria-labelledby="co-cat" disabled={add.isPending} value={value ?? ''}
          onChange={(e) => {
            const picked = e.target.value;
            if (picked === WRITE) setTyping('');
            else if (picked.startsWith('+')) add.mutate(picked.slice(1));
            else onChange(picked || null);
          }}>
          <option value="">{t('no_category')}</option>
          {categories.data?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          {ideas.length > 0 && <optgroup label={t('suggestions')}>{ideas.map((name) => <option key={name} value={`+${name}`}>{name}</option>)}</optgroup>}
          <option value={WRITE}>{t('new_category')}</option>
        </select>
      ) : (
        <form className="co-inline" onSubmit={(e) => { e.preventDefault(); if (typing.trim()) add.mutate(typing.trim()); }}>
          <input autoFocus className="adm-input" aria-labelledby="co-cat" placeholder={t('category_name')} maxLength={60} value={typing} onChange={(e) => setTyping(e.target.value)} />
          <button type="submit" className="co-icon" aria-label={t('add')} disabled={!typing.trim() || add.isPending}>✓</button>
          <button type="button" className="co-icon" aria-label={t('cancel')} onClick={() => setTyping(null)}>✕</button>
        </form>
      )}
      {add.isError && <span className="co-error" role="alert">{t('action_failed')}</span>}
    </div>
  );
}

function Checklist({ items, onChange }: { items: NoteForm['checklist']; onChange: (items: NoteForm['checklist']) => void }) {
  const { t } = useT();
  const [focusId, setFocusId] = useState<string | null>(null);
  const insert = (after: number) => {
    if (items.length >= 200) return;
    const made = { id: newId(), text: '', done: false };
    setFocusId(made.id);
    onChange([...items.slice(0, after + 1), made, ...items.slice(after + 1)]);
  };
  const removeAt = (index: number) => {
    setFocusId(items[index - 1]?.id ?? null);
    onChange(items.filter((_, at) => at !== index));
  };
  const change = (index: number, patch: Partial<NoteForm['checklist'][number]>) =>
    onChange(items.map((item, at) => (at === index ? { ...item, ...patch } : item)));

  return (
    <div className="co-check">
      {items.length > 0 && <span className="co-hint">{t('checklist')} {progress(items)}</span>}
      {items.map((item, index) => (
        <div key={item.id} className="co-check-row">
          <input type="checkbox" aria-label={item.text || t('item')} checked={item.done} onChange={(e) => change(index, { done: e.target.checked })} />
          <input
            className={item.done ? 'is-done' : undefined} placeholder={t('item')} aria-label={t('item')} maxLength={500}
            ref={(node) => { if (node && focusId === item.id && document.activeElement !== node) { node.focus(); setFocusId(null); } }}
            value={item.text} onChange={(e) => change(index, { text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); insert(index); }
              if (e.key === 'Backspace' && !item.text) { e.preventDefault(); removeAt(index); }
            }}
          />
          <button type="button" className="co-icon" aria-label={t('remove_item')} onClick={() => removeAt(index)}>✕</button>
        </div>
      ))}
      <button type="button" className="co-link" onClick={() => insert(items.length - 1)}>+ {t(items.length ? 'item' : 'checklist')}</button>
    </div>
  );
}

/** A text box as tall as its text, so a long note scrolls as one page. */
function Growing({ value, onChange, label, ...rest }: {
  value: string; onChange: (value: string) => void; label: string; className: string; placeholder: string; maxLength: number;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${node.scrollHeight}px`;
  }, [value]);
  return <textarea {...rest} ref={ref} rows={4} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />;
}
