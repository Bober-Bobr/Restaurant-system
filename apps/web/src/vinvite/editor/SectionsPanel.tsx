import { useState } from 'react';
import { PhotoUploadField } from '../../components/PhotoUploadField';
import { VideoUploadField } from '../../components/VideoUploadField';
import { ART_LIBRARY } from '../design/pictures';
import { useViT, type ViKey } from '../i18n';
import {
  ADDED_KINDS, SECTION_ALIGN, SECTION_EDGE, SECTION_FRAME, SECTION_PATTERN, SECTION_SPACE,
  type AddedKind, type AddedSection, type LocalizedText, type SectionBack, type SectionInfo, type TemplateField,
} from '../templates/types';
import { getPath } from '../templates/utils';
import { useEditor } from './context';
import { FieldEditor, Labelled, Switch } from './fields';
import { Library } from './PhotoTool';
import { SAMPLE, copySection, dropSection, editSection, insertSection, layGround, makeSection, movableIds, moveTo, styleSection, write } from './sectionOps';
import { useEd, type EdKey } from './strings';

// ── Sections ─────────────────────────────────────────────────────────────────
// Three screens in one panel: the list, one section, and the choice of a new one.

const KIND_ICON: Record<AddedKind, string> = { text: '¶', photo: '🖼', quote: '❝', gallery: '▦', video: '🎬', button: '⬭', divider: '✦', faq: '?' };

export function useSectionNames() {
  const t = useViT();
  const e = useEd();
  const { template, layer } = useEditor();
  const flagOf = (s: SectionInfo): TemplateField | undefined =>
    (s.opt ? template.fields.find((f) => f.type === 'toggle' && f.path === `hidden.${s.opt}`) : undefined);
  const nameOf = (s: SectionInfo): string => {
    const added = layer.added?.find((a) => a.id === s.id);
    if (added) return e(`a_${added.kind}` as EdKey);
    const flag = flagOf(s);
    return (flag && t(flag.labelKey as ViKey)) || s.title || e('untitled');
  };
  return { flagOf, nameOf };
}

export function SectionsPanel({ chosen, onChoose, adding, setAdding, onEditTexts }: {
  chosen: string | null;
  onChoose: (id: string | null) => void;
  /** The section a new one goes after; null while nothing is being added. */
  adding: { after: string | null } | null;
  setAdding: (a: { after: string | null } | null) => void;
  onEditTexts: (section: string) => void;
}) {
  const e = useEd();
  const { template, layer, sections, setLayer, goTo } = useEditor();
  const section = sections.find((s) => s.id === chosen);

  if (adding) {
    const add = (kind: AddedKind) => {
      const made = makeSection(kind);
      // Its own neighbours' pictures rather than another template's.
      const near = ART_LIBRARY.filter((a) => a.template === template.id).slice(2).map((a) => a.url);
      if (made.images && near.length > 2) made.images = near.slice(0, made.images.length);
      setLayer((l) => insertSection(l, sections, made, adding.after));
      setAdding(null);
      onChoose(made.id);
      // It is on the page only once the page has been told.
      window.setTimeout(() => goTo(made.id), 250);
    };
    return (
      <>
        <button type="button" className="ed-link" onClick={() => setAdding(null)}>← {e('all_sections')}</button>
        <div className="ed-kinds">
          {ADDED_KINDS.map((k) => (
            <button key={k} type="button" onClick={() => add(k)}><span aria-hidden>{KIND_ICON[k]}</span>{e(`a_${k}` as EdKey)}</button>
          ))}
        </div>
      </>
    );
  }
  if (section) return <OneSection section={section} onBack={() => onChoose(null)} onChoose={onChoose} setAdding={setAdding} onEditTexts={onEditTexts} />;
  // Chosen but not on the page yet: just added, or just undone.
  if (chosen && layer.added?.some((a) => a.id === chosen)) return null;
  return <SectionList onChoose={onChoose} setAdding={setAdding} />;
}

function SectionList({ onChoose, setAdding }: { onChoose: (id: string) => void; setAdding: (a: { after: string | null }) => void }) {
  const e = useEd();
  const { template, design, sections, set, setLayer, goTo } = useEditor();
  const { flagOf, nameOf } = useSectionNames();
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ids = movableIds(sections);
  const used = new Set(sections.map((s) => flagOf(s)?.key));
  const rest = template.fields.filter((f) => f.type === 'toggle' && !used.has(f.key));

  return (
    <>
      <p className="ed-hint">{e('sections_hint')}</p>
      <ol className="ed-sections">
        {sections.map((s) => {
          const flag = flagOf(s);
          const off = !!flag && getPath(design.config, flag.path) === true;
          const name = nameOf(s);
          const at = ids.indexOf(s.id);
          return (
            <li
              key={s.id} className={[off && 'is-off', held === s.id && 'is-held', over === s.id && held && held !== s.id && 'is-over'].filter(Boolean).join(' ') || undefined}
              draggable={s.movable}
              onDragStart={(ev) => { setHeld(s.id); ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', s.id); }}
              onDragOver={(ev) => { if (held && s.movable) { ev.preventDefault(); setOver(s.id); } }}
              onDrop={(ev) => { ev.preventDefault(); if (held && at >= 0) setLayer((l) => moveTo(l, sections, held, at)); setHeld(null); setOver(null); }}
              onDragEnd={() => { setHeld(null); setOver(null); }}
            >
              <span className="ed-grip" aria-hidden title={s.movable ? undefined : e('stays')}>{s.movable ? '⠿' : '📌'}</span>
              <button type="button" className="ed-sec-name" onClick={() => { onChoose(s.id); goTo(s.id); }}>
                {name}{s.title && s.title !== name && <small>{s.title}</small>}
              </button>
              {s.movable && (
                <span className="ed-updown">
                  <button type="button" disabled={at === 0} onClick={() => setLayer((l) => moveTo(l, sections, s.id, at - 1))} aria-label={`${e('move_up')}: ${name}`}>▲</button>
                  <button type="button" disabled={at === ids.length - 1} onClick={() => setLayer((l) => moveTo(l, sections, s.id, at + 1))} aria-label={`${e('move_down')}: ${name}`}>▼</button>
                </span>
              )}
              {flag && (
                <button type="button" className="ed-icon" aria-pressed={!off} onClick={() => set(flag.path, !off)} title={off ? e('show') : e('hide')} aria-label={`${off ? e('show') : e('hide')}: ${name}`}>
                  {off ? '🚫' : '👁'}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" className="vi-btn vi-btn-primary" onClick={() => setAdding({ after: null })}>＋ {e('add_section')}</button>
      {rest.length > 0 && (
        <div className="ed-block">
          <span className="ed-label">{e('other_parts')}</span>
          {rest.map((f) => <FieldEditor key={f.key} field={f} />)}
        </div>
      )}
    </>
  );
}

function OneSection({ section, onBack, onChoose, setAdding, onEditTexts }: {
  section: SectionInfo;
  onBack: () => void;
  onChoose: (id: string | null) => void;
  setAdding: (a: { after: string | null }) => void;
  onEditTexts: (section: string) => void;
}) {
  const e = useEd();
  const t = useViT();
  const { template, design, layer, sections, set, setLayer } = useEditor();
  const { flagOf, nameOf } = useSectionNames();
  const d = layer.sections?.[section.id] ?? {};
  const added = layer.added?.find((a) => a.id === section.id);
  const flag = flagOf(section);
  const hasTexts = template.groups.some((g) => g.section === section.id);
  const style = (patch: Parameters<typeof styleSection>[2]) => setLayer((l) => styleSection(l, section.id, patch));

  return (
    <>
      <button type="button" className="ed-link" onClick={onBack}>← {e('all_sections')}</button>
      <h3 className="ed-sec-title">{nameOf(section)}</h3>
      <div className="ed-row">
        {hasTexts && <button type="button" className="vi-btn vi-btn-ghost" onClick={() => onEditTexts(section.id)}>✏️ {e('edit_texts')}</button>}
        <button type="button" className="vi-btn vi-btn-ghost" onClick={() => setAdding({ after: section.id })}>＋ {e('add_below')}</button>
        {added && (
          <button
            type="button" className="vi-btn vi-btn-ghost"
            onClick={() => {
              const made = copySection(layer, sections, added.id);
              if (made) { setLayer(() => made.layer); onChoose(made.id); }
            }}
          >⧉ {e('duplicate')}</button>
        )}
        {added && <button type="button" className="vi-btn vi-btn-ghost is-danger" onClick={() => { onBack(); setLayer((l) => dropSection(l, added.id)); }}>🗑 {t('delete')}</button>}
      </div>
      {flag && <Switch label={e('show')} on={getPath(design.config, flag.path) !== true} onChange={(v) => set(flag.path, !v)} />}
      {added && <AddedFields s={added} />}

      <Ground section={section} back={d.back} />
      {added?.kind !== 'divider' && <Choice label={e('align')} value={d.align} list={SECTION_ALIGN} prefix="al_" icon={(k) => <AlignIcon k={k} />} onChange={(align) => style({ align })} />}
      <Choice label={e('frame')} value={d.frame} list={SECTION_FRAME} prefix="fr_" icon={(k) => <i className="ed-frame" data-k={k} />} onChange={(frame) => style({ frame })} />
      <Choice label={e('edge')} hint={e('edge_hint')} value={d.edge} list={SECTION_EDGE} prefix="eg_" icon={(k) => <i className="ed-edge" data-k={k} />} onChange={(edge) => style({ edge })} />
      <Choice label={e('space')} value={d.space} list={SECTION_SPACE} prefix="sp_" icon={(k) => <i className="ed-space" data-k={k} />} onChange={(space) => style({ space })} />
      {Object.keys(d).length > 0 && (
        <button type="button" className="ed-link" onClick={() => setLayer((l) => ({ ...l, sections: dropSection({ sections: l.sections }, section.id).sections }))}>↺ {e('reset_section')}</button>
      )}
    </>
  );
}

/** A row of little pictures, the first of which is "as it is". */
function Choice<K extends string>({ label, hint, value, list, prefix, icon, onChange }: {
  label: string; hint?: string; value: K | undefined; list: readonly K[]; prefix: string; icon: (k: K) => React.ReactNode; onChange: (k: K | undefined) => void;
}) {
  const e = useEd();
  return (
    <div className="ed-block">
      <span className="ed-label">{label}</span>
      <div className="ed-tiles">
        <button type="button" aria-pressed={!value} onClick={() => onChange(undefined)}><span aria-hidden>—</span>{e('b_own')}</button>
        {list.map((k) => (
          <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}><span aria-hidden>{icon(k)}</span>{e(`${prefix}${k}` as EdKey)}</button>
        ))}
      </div>
      {hint && <p className="ed-hint">{hint}</p>}
    </div>
  );
}

const AlignIcon = ({ k }: { k: string }) => (
  <svg viewBox="0 0 24 18" width="24" height="18" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    {[16, 10, 14].map((w, i) => {
      const x = k === 'left' ? 2 : k === 'right' ? 22 - w : 12 - w / 2;
      return <line key={w} x1={x} x2={x + w} y1={3 + i * 6} y2={3 + i * 6} />;
    })}
  </svg>
);

const PLAIN = ['light', 'soft', 'gradient', 'dark'] as const;

function Ground({ section, back }: { section: SectionInfo; back: SectionBack | undefined }) {
  const e = useEd();
  const { setLayer } = useEditor();
  const lay = (b: SectionBack | undefined, tag?: string) => setLayer((l) => layGround(l, section, b), tag);
  const tile = (kind: SectionBack['kind'], make: () => SectionBack) => (
    <button key={kind} type="button" aria-pressed={back?.kind === kind} onClick={() => lay(make())}>
      <i className="ed-ground" data-k={kind} aria-hidden />{e(`b_${kind}` as EdKey)}
    </button>
  );
  return (
    <div className="ed-block">
      <span className="ed-label">{e('background')}</span>
      <div className="ed-tiles">
        <button type="button" aria-pressed={!back} onClick={() => lay(undefined)}><span aria-hidden>—</span>{e('b_own')}</button>
        {PLAIN.map((k) => tile(k, () => ({ kind: k })))}
        {tile('colour', () => ({ kind: 'colour', colour: '#e9dcc9' }))}
        {tile('pattern', () => ({ kind: 'pattern', pattern: 'petals', dark: section.dark }))}
        {tile('photo', () => ({ kind: 'photo', url: ART_LIBRARY[0]?.url ?? '', dark: true }))}
        {tile('video', () => ({ kind: 'video', url: '', dark: true }))}
      </div>
      {back?.kind === 'colour' && (
        <label className="ed-inline"><span>{e('own_colour')}</span><input type="color" value={back.colour} onChange={(ev) => lay({ kind: 'colour', colour: ev.target.value }, `back.${section.id}`)} /></label>
      )}
      {back?.kind === 'pattern' && (
        <>
          <div className="ed-tiles">
            {SECTION_PATTERN.map((p) => <button key={p} type="button" aria-pressed={back.pattern === p} onClick={() => lay({ ...back, pattern: p })} aria-label={p}><i className="ed-pattern" data-k={p} aria-hidden /></button>)}
          </div>
          <Switch label={e('b_dark')} on={!!back.dark} onChange={(dark) => lay({ ...back, dark })} />
        </>
      )}
      {(back?.kind === 'photo' || back?.kind === 'video') && <Switch label={e('veil_dark')} on={!!back.dark} onChange={(dark) => lay({ ...back, dark })} />}
      {back?.kind === 'photo' && (
        <>
          <PhotoUploadField cta={e('upload')} hint="" value={back.url || null} onChange={(u) => lay({ ...back, url: u ?? '' })} restaurantId="" height={110} />
          <Library first={6} onChoose={(u) => lay({ ...back, url: u })} />
        </>
      )}
      {back?.kind === 'video' && <VideoUploadField cta={e('upload_video')} hint="" value={back.url || null} onChange={(u) => lay({ ...back, url: u ?? '' })} restaurantId="" height={110} />}
    </div>
  );
}

// ── The words and pictures of an added section ───────────────────────────────

function AddedFields({ s }: { s: AddedSection }) {
  const e = useEd();
  const t = useViT();
  const { lang, setLayer } = useEditor();
  const put = (patch: Partial<AddedSection>, tag?: string) => setLayer((l) => editSection(l, s.id, patch), tag && `${s.id}.${tag}`);
  const sample = SAMPLE[s.kind];
  const line = (key: 'title' | 'text' | 'label', label: string, many = false) => (
    <Line label={label} many={many} value={s[key]?.[lang] ?? ''} onChange={(v) => put({ [key]: write(s[key], sample[key], lang, v) }, `${key}.${lang}`)} />
  );
  const images = s.images ?? [];
  const items = s.items ?? [];
  const item = (i: number, key: 'q' | 'a', v: string) => {
    const from = sample.items?.find((x) => x[key][lang] === items[i]?.[key][lang])?.[key];
    put({ items: items.map((x, j) => (j === i ? { ...x, [key]: write(x[key], from, lang, v) } : x)) }, `${i}.${key}.${lang}`);
  };

  return (
    <div className="ed-block">
      {s.kind !== 'quote' && s.kind !== 'divider' && s.kind !== 'button' && line('title', e('f_title'))}
      {(s.kind === 'text' || s.kind === 'photo' || s.kind === 'quote') && line('text', e(s.kind === 'quote' ? 'a_quote' : 'f_text'), true)}
      {s.kind === 'quote' && line('label', e('f_who'))}
      {s.kind === 'button' && line('label', e('f_button'))}
      {s.kind === 'button' && <Line label={e('f_link')} value={s.url ?? ''} onChange={(url) => put({ url }, 'url')} placeholder="t.me/aziz" />}
      {s.kind === 'video' && <VideoUploadField cta={e('upload_video')} hint="" value={s.url || null} onChange={(url) => put({ url: url ?? '' })} restaurantId="" />}
      {s.kind === 'photo' && (
        <>
          <PhotoUploadField cta={e('upload')} hint="" value={images[0] || null} onChange={(u) => put({ images: u ? [u] : [] })} restaurantId="" height={130} />
          <Library first={6} onChoose={(u) => put({ images: [u] })} />
          <div className="ed-chips">
            {(['left', 'right'] as const).map((side) => <button key={side} type="button" aria-pressed={(s.side ?? 'left') === side} onClick={() => put({ side })}>{e('f_side')}: {e(`on_${side}`).toLowerCase()}</button>)}
          </div>
        </>
      )}
      {s.kind === 'gallery' && (
        <>
          <div className="ed-library">
            {images.map((u, i) => (
              <span key={`${u}-${i}`} className="ed-art">
                <img src={ART_LIBRARY.find((a) => a.url === u)?.thumb ?? u} alt="" />
                <button type="button" className="ed-art-x" onClick={() => put({ images: images.filter((_, j) => j !== i) })} aria-label={t('delete')}>✕</button>
              </span>
            ))}
          </div>
          {/* Always empty: whatever is uploaded joins the row above. */}
          <PhotoUploadField cta={e('upload')} hint="" value={null} onChange={(u) => { if (u) put({ images: [...images, u] }); }} restaurantId="" height={96} />
          <Library first={6} onChoose={(u) => put({ images: [...images, u] })} />
        </>
      )}
      {s.kind === 'divider' && (
        <div className="ed-chips">
          {(['line', 'star', 'heart', 'leaf'] as const).map((o) => <button key={o} type="button" aria-pressed={(s.ornament ?? 'line') === o} onClick={() => put({ ornament: o })} aria-label={`${e('ornament')}: ${o}`}>{{ line: '—', star: '✦', heart: '♥', leaf: '❧' }[o]}</button>)}
        </div>
      )}
      {s.kind === 'faq' && (
        <>
          {items.map((x, i) => (
            <div key={i} className="ed-item">
              <Line label={e('f_question')} value={x.q[lang] ?? ''} onChange={(v) => item(i, 'q', v)} />
              <Line label={e('f_answer')} many value={x.a[lang] ?? ''} onChange={(v) => item(i, 'a', v)} />
              <button type="button" className="ed-link is-danger" onClick={() => put({ items: items.filter((_, j) => j !== i) })}>{t('delete')}</button>
            </div>
          ))}
          <button type="button" className="vi-btn vi-btn-ghost" onClick={() => put({ items: [...items, { q: {} as LocalizedText, a: {} as LocalizedText }] })}>＋ {t('add_item')}</button>
        </>
      )}
    </div>
  );
}

function Line({ label, value, onChange, many, placeholder }: { label: string; value: string; onChange: (v: string) => void; many?: boolean; placeholder?: string }) {
  return (
    <Labelled label={label}>
      {many
        ? <textarea className="vi-input" rows={4} value={value} aria-label={label} onChange={(ev) => onChange(ev.target.value)} />
        : <input className="vi-input" value={value} placeholder={placeholder} aria-label={label} onChange={(ev) => onChange(ev.target.value)} />}
    </Labelled>
  );
}
