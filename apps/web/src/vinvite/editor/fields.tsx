import type { ReactNode } from 'react';
import { AudioUploadField } from '../../components/AudioUploadField';
import { PhotoUploadField } from '../../components/PhotoUploadField';
import { useViT, type ViKey } from '../i18n';
import type { GalleryItem, QuoteItem, ScheduleItem, TemplateField } from '../templates/types';
import { getPath, whenMode } from '../templates/utils';
import { useEditor } from './context';
import { asText, isLocalized, spellName } from './languages';
import { useEd, type EdKey } from './strings';

// ── One field, in one language ───────────────────────────────────────────────

/** The two names a template asks for twice, and the word between them. */
const CLEARER: Record<string, EdKey> = {
  groomFull: 'groom_full', brideFull: 'bride_full', groomFull2: 'groom_full', brideFull2: 'bride_full', amp: 'between_names',
};

const isName = (f: TemplateField) => isLocalized(f) && /^(groom|bride|honoree|name)/i.test(f.key) && !/family/i.test(f.key);

export function useFieldLabel() {
  const t = useViT();
  const e = useEd();
  return (f: TemplateField): string => (CLEARER[f.key] ? e(CLEARER[f.key]!) : t(f.labelKey as ViKey));
}

export function Labelled({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="ed-field">
      <div className="ed-field-top"><span className="ed-label">{label}</span>{aside}</div>
      {children}
    </div>
  );
}

export function FieldEditor({ field, autoFocus }: { field: TemplateField; autoFocus?: boolean }) {
  const { template, design, lang, set } = useEditor();
  const e = useEd();
  const label = useFieldLabel()(field);
  const value = getPath(design.config, field.path);

  switch (field.type) {
    case 'localized-text':
    case 'localized-textarea': {
      const text = asText(value);
      const write = (v: string) => set(field.path, { ...text, [lang]: v }, `${field.path}.${lang}`);
      // Offered for names only: a name is spelled in another alphabet, and
      // anything else would have to be translated, which this cannot do.
      // And only from a name somebody typed — not from the sample.
      const sample = asText(getPath(template.defaultConfig, field.path));
      const from = isName(field)
        ? design.languages.find((l) => l !== lang && (text[l] ?? '').trim() && text[l] !== sample[l])
        : undefined;
      const spelled = from ? spellName(text[from]!, lang) : '';
      return (
        <Labelled
          label={label}
          aside={from && spelled !== (text[lang] ?? '') && (
            <button type="button" className="ed-link" onClick={() => write(spelled)} title={spelled}>
              {e('from_lang', { lang: from.toUpperCase() })}
            </button>
          )}
        >
          {field.type === 'localized-textarea' ? (
            <textarea
              className="vi-input" rows={4} value={text[lang] ?? ''} aria-label={label} autoFocus={autoFocus}
              onChange={(ev) => write(ev.target.value)}
            />
          ) : (
            <input
              className="vi-input" value={text[lang] ?? ''} placeholder={field.placeholder} aria-label={label} autoFocus={autoFocus}
              onChange={(ev) => write(ev.target.value)}
            />
          )}
        </Labelled>
      );
    }
    case 'text':
      return (
        <Labelled label={label}>
          <input
            className="vi-input" value={typeof value === 'string' ? value : ''} placeholder={field.placeholder} aria-label={label}
            autoFocus={autoFocus} onChange={(ev) => set(field.path, ev.target.value, field.path)}
          />
        </Labelled>
      );
    case 'datetime': {
      const iso = typeof value === 'string' ? value : '';
      return (
        <Labelled label={label}>
          <input
            className="vi-input" type="datetime-local" value={iso.slice(0, 16)} aria-label={label}
            onChange={(ev) => set(field.path, ev.target.value ? `${ev.target.value}:00` : '', field.path)}
          />
        </Labelled>
      );
    }
    case 'image':
      return <PhotoUploadField label={label} cta={e('upload')} hint="" value={typeof value === 'string' ? value : null} onChange={(url) => set(field.path, url ?? '')} restaurantId="" />;
    case 'audio':
      return <AudioUploadField label={label} value={typeof value === 'string' ? value : null} onChange={(url) => set(field.path, url ?? '')} restaurantId="" />;
    case 'toggle': {
      // The stored value is the HIDDEN flag; the switch says "shown".
      const on = value !== true;
      return <Switch label={label} on={on} onChange={(v) => set(field.path, !v)} />;
    }
    case 'palette': return <PaletteEditor field={field} />;
    case 'gallery': return <GalleryEditor field={field} />;
    case 'schedule': return <ScheduleEditor field={field} />;
    case 'quotes': return <QuotesEditor field={field} />;
    default: return null;
  }
}

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="ed-switch">
      <span>{label}</span>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden />
    </label>
  );
}

// ── Lists ────────────────────────────────────────────────────────────────────

function useList<T>(field: TemplateField): { items: T[]; put: (next: T[], tag?: string) => void; edit: (i: number, patch: Partial<T>, tag?: string) => void; move: (i: number, by: number) => void } {
  const { design, set } = useEditor();
  const raw = getPath(design.config, field.path);
  const items = (Array.isArray(raw) ? raw : []) as T[];
  const put = (next: T[], tag?: string) => set(field.path, next, tag);
  return {
    items, put,
    edit: (i, patch, tag) => put(items.map((it, j) => (j === i ? { ...it, ...patch } : it)), tag ? `${field.path}.${i}.${tag}` : undefined),
    move: (i, by) => {
      const to = i + by;
      if (to < 0 || to >= items.length) return;
      const next = [...items];
      const [m] = next.splice(i, 1);
      next.splice(to, 0, m!);
      put(next);
    },
  };
}

function RowTools({ i, count, onMove, onRemove }: { i: number; count: number; onMove: (by: number) => void; onRemove: () => void }) {
  const t = useViT();
  return (
    <span className="ed-rowtools">
      <button type="button" disabled={i === 0} onClick={() => onMove(-1)} aria-label="↑">↑</button>
      <button type="button" disabled={i === count - 1} onClick={() => onMove(1)} aria-label="↓">↓</button>
      <button type="button" className="is-danger" onClick={onRemove} aria-label={t('delete')} title={t('delete')}>✕</button>
    </span>
  );
}

function PaletteEditor({ field }: { field: TemplateField }) {
  const t = useViT();
  const { items, put } = useList<string>(field);
  const label = useFieldLabel()(field);
  return (
    <Labelled label={label}>
      <div className="ed-swatches">
        {items.map((hex, i) => (
          <span key={i} className="ed-swatch">
            <input
              type="color" value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#b08d4f'} aria-label={`${label} ${i + 1}`}
              onChange={(e) => put(items.map((c, j) => (j === i ? e.target.value : c)), `${field.path}.${i}`)}
            />
            <button type="button" onClick={() => put(items.filter((_, j) => j !== i))} aria-label={t('delete')}>✕</button>
          </span>
        ))}
        <button type="button" className="ed-add-dot" onClick={() => put([...items, '#b08d4f'])} aria-label={t('add_item')}>＋</button>
      </div>
    </Labelled>
  );
}

export function GalleryEditor({ field }: { field: TemplateField }) {
  const t = useViT();
  const e = useEd();
  const { lang } = useEditor();
  const { items, put, edit, move } = useList<GalleryItem>(field);
  const label = useFieldLabel()(field);
  return (
    <Labelled label={label}>
      {items.map((item, i) => (
        <div key={i} className="ed-item">
          <PhotoUploadField cta={e('upload')} hint="" value={item.image || null} onChange={(url) => edit(i, { image: url ?? '' })} restaurantId="" height={120} />
          <input
            className="vi-input" placeholder={t('fld_caption')} aria-label={t('fld_caption')} value={asText(item.caption)[lang] ?? ''}
            onChange={(ev) => edit(i, { caption: { ...asText(item.caption), [lang]: ev.target.value } }, lang)}
          />
          <RowTools i={i} count={items.length} onMove={(by) => move(i, by)} onRemove={() => put(items.filter((_, j) => j !== i))} />
        </div>
      ))}
      <button type="button" className="vi-btn vi-btn-ghost" onClick={() => put([...items, { image: '', caption: {} }])}>＋ {t('add_item')}</button>
    </Labelled>
  );
}

function ScheduleEditor({ field }: { field: TemplateField }) {
  const t = useViT();
  const { lang } = useEditor();
  const { items, put, edit, move } = useList<ScheduleItem>(field);
  const label = useFieldLabel()(field);
  return (
    <Labelled label={label}>
      {items.map((item, i) => {
        const clock = whenMode(item) === 'time';
        return (
          <div key={i} className="ed-item">
            <div className="ed-row">
              <input
                className="vi-input ed-when" type={clock ? 'time' : 'text'} value={item.time} placeholder={t('fld_year')}
                aria-label={clock ? t('fld_time') : t('fld_year')} onChange={(ev) => edit(i, { time: ev.target.value }, 'time')}
              />
              {/* Switching clears the value: carrying "19:00" into a year would look like a bug. */}
              <button type="button" className="ed-link" onClick={() => edit(i, { mode: clock ? 'text' : 'time', time: '' })}>
                {clock ? t('fld_use_year') : t('fld_use_time')}
              </button>
            </div>
            <input
              className="vi-input" placeholder={t('fld_label')} aria-label={t('fld_label')} value={asText(item.label)[lang] ?? ''}
              onChange={(ev) => edit(i, { label: { ...asText(item.label), [lang]: ev.target.value } }, lang)}
            />
            <RowTools i={i} count={items.length} onMove={(by) => move(i, by)} onRemove={() => put(items.filter((_, j) => j !== i))} />
          </div>
        );
      })}
      {/* A new entry is the same kind as the last: a story goes on producing
          years, a programme goes on producing clock times. */}
      <button
        type="button" className="vi-btn vi-btn-ghost"
        onClick={() => {
          const mode = items.length ? whenMode(items[items.length - 1]!) : 'time';
          put([...items, { time: mode === 'time' ? '19:00' : '', label: {}, mode }]);
        }}
      >＋ {t('add_item')}</button>
    </Labelled>
  );
}

function QuotesEditor({ field }: { field: TemplateField }) {
  const t = useViT();
  const { lang } = useEditor();
  const { items, put, edit, move } = useList<QuoteItem>(field);
  const label = useFieldLabel()(field);
  return (
    <Labelled label={label}>
      {items.map((item, i) => (
        <div key={i} className="ed-item">
          <input className="vi-input" placeholder={t('fld_author')} aria-label={t('fld_author')} value={item.author ?? ''} onChange={(ev) => edit(i, { author: ev.target.value }, 'author')} />
          <textarea
            className="vi-input" rows={3} placeholder={t('fld_quote')} aria-label={t('fld_quote')} value={asText(item.text)[lang] ?? ''}
            onChange={(ev) => edit(i, { text: { ...asText(item.text), [lang]: ev.target.value } }, lang)}
          />
          <RowTools i={i} count={items.length} onMove={(by) => move(i, by)} onRemove={() => put(items.filter((_, j) => j !== i))} />
        </div>
      ))}
      <button type="button" className="vi-btn vi-btn-ghost" onClick={() => put([...items, { author: '', text: {} }])}>＋ {t('add_item')}</button>
    </Labelled>
  );
}
