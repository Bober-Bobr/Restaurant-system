import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioUploadField } from '../../components/AudioUploadField';
import { PhotoUploadField } from '../../components/PhotoUploadField';
import { VideoUploadField } from '../../components/VideoUploadField';
import { FONT_PAIRS, fontHref, getFontPair } from '../design/fontPairs';
import { LOOKS, TONES, TONE_FILTER, chooseLook, getLook, paletteFromPixels, shuffleLook, type LookChoice } from '../design/looks';
import { ART_LIBRARY, ART_SETS, artSet, pictureNow, type Picture } from '../design/pictures';
import { getTemplateMeta } from '../templates/meta';
import { ownPalette, type Palette } from '../design/recolor';
import { useViT, type ViKey } from '../i18n';
import { useVInviteStore } from '../store';
import { OPENINGS, type AdminParticlePreset, type AdminParticles, type AdminTrail, type TemplateField } from '../templates/types';
import { getPath } from '../templates/utils';
import { IMAGE_ACCEPT } from '../../utils/uploadFormats';
import { useEditor } from './context';
import { FieldEditor, GalleryEditor, Switch } from './fields';
import { missingIn } from './languages';
import { MyLooks } from './MyLooks';
import { PhotoTool } from './PhotoTool';
import { useEd, type EdKey } from './strings';

// ── Text ─────────────────────────────────────────────────────────────────────

/** What belongs to the other panels: pictures, music and the show/hide flags. */
const ELSEWHERE = new Set(['image', 'gallery', 'audio', 'toggle']);

export function TextPanel({ open, setOpen }: { open: string | null; setOpen: (key: string | null) => void }) {
  const e = useEd();
  const t = useViT();
  const { template, design, lang, goTo } = useEditor();
  const [onlyMissing, setOnlyMissing] = useState(false);
  const missing = useMemo(() => missingIn(template, design, lang), [template, design, lang]);
  // Translating the last one must not leave an empty panel behind.
  useEffect(() => { if (!missing.length) setOnlyMissing(false); }, [missing.length]);
  // The list is held while it is being worked through: taken from `missing`
  // live, a field would vanish from under the cursor at its first letter.
  const [held, setHeld] = useState<TemplateField[]>([]);

  const groups = template.groups
    .map((g) => ({ ...g, fields: template.fields.filter((f) => f.group === g.key && !ELSEWHERE.has(f.type)) }))
    .filter((g) => g.fields.length > 0);

  return (
    <>
      <p className="ed-hint">{e('text_hint')}</p>
      {missing.length > 0 && !onlyMissing && (
        <div className="ed-notice">
          <strong>{e('missing', { n: missing.length })}</strong>
          <span>{e('missing_hint')}</span>
          <button type="button" className="ed-link" onClick={() => { setHeld(missing); setOnlyMissing(true); }}>{e('missing_show')}</button>
        </div>
      )}
      {onlyMissing ? (
        <>
          <button type="button" className="ed-link" onClick={() => setOnlyMissing(false)}>← {e('all_texts')}</button>
          {held.map((f) => <FieldEditor key={f.key} field={f} />)}
        </>
      ) : groups.map((g) => {
        const isOpen = open === g.key;
        return (
          <section key={g.key} className={`ed-group${isOpen ? ' is-open' : ''}`}>
            <button
              type="button" className="ed-group-head" aria-expanded={isOpen}
              onClick={() => { setOpen(isOpen ? null : g.key); if (!isOpen && g.section) goTo(g.section); }}
            >
              <span aria-hidden>{g.icon}</span>{t(g.labelKey as ViKey)}<i aria-hidden>{isOpen ? '−' : '+'}</i>
            </button>
            {isOpen && <div className="ed-group-body">{g.fields.map((f) => <FieldEditor key={f.key} field={f} />)}</div>}
          </section>
        );
      })}
    </>
  );
}

// ── Look ─────────────────────────────────────────────────────────────────────

const PALETTE_KEYS: (keyof Palette)[] = ['paper', 'ink', 'accent', 'accent2', 'deep'];

/** Loads the faces the list is drawn in, once the list is looked at. */
export function usePairFaces() {
  useEffect(() => {
    for (const p of FONT_PAIRS) {
      const id = `ed-face-${p.key}`;
      if (document.getElementById(id)) continue;
      const link = document.createElement('link');
      link.id = id; link.rel = 'stylesheet'; link.href = fontHref(p);
      document.head.appendChild(link);
    }
  }, []);
}

export function LookGrid({ value, onChoose, children }: { value: LookChoice | undefined; onChoose: (l: LookChoice) => void; children?: React.ReactNode }) {
  const locale = useVInviteStore((s) => s.locale);
  return (
    <div className="ed-looks">
      {children}
      {LOOKS.map((l) => {
        const on = value?.id === l.id && value.palette?.deep === l.palette.deep && value.fonts === l.fonts;
        return (
          <button key={l.id} type="button" className="ed-look" aria-pressed={on} onClick={() => onChoose(chooseLook(l))} style={{ background: l.palette.paper, color: l.palette.ink }}>
            <b style={{ fontFamily: getFontPair(l.fonts)?.display }}>Аа</b>
            <span className="ed-look-dots" aria-hidden>
              {[l.palette.deep, l.palette.accent, l.palette.accent2].map((c) => <i key={c} style={{ background: c }} />)}
            </span>
            <span className="ed-look-name">{l.name[locale]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function LookPanel() {
  const e = useEd();
  const { template, layer, setLayer } = useEditor();
  usePairFaces();
  const look = layer.look;
  const [locks, setLocks] = useState({ colors: false, fonts: false });
  const [bad, setBad] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const put = (next: LookChoice | undefined, tag?: string) => setLayer((l) => ({ ...l, look: next && Object.keys(next).length ? next : undefined }), tag);

  // With no look chosen the wells show the template's own colours, so the first
  // touch of one starts from what is on the screen.
  const own = useMemo(() => ownPalette(template.html), [template]);
  const palette = look?.palette ?? own;

  const readPhoto = async (f: File | undefined) => {
    if (!f) return;
    setBad(false);
    try {
      const bmp = await createImageBitmap(f);
      const c = document.createElement('canvas');
      c.width = 72; c.height = 72;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(bmp, 0, 0, 72, 72);
      const p = paletteFromPixels(ctx.getImageData(0, 0, 72, 72).data);
      if (!p) throw new Error('empty');
      put({ ...look, id: undefined, palette: p });
    } catch { setBad(true); } finally { if (file.current) file.current.value = ''; }
  };

  const lock = (which: 'colors' | 'fonts') => (
    <button
      type="button" className="ed-lock" aria-pressed={locks[which]} title={e('lock')} aria-label={e('lock')}
      onClick={() => setLocks((l) => ({ ...l, [which]: !l[which] }))}
    >{locks[which] ? '🔒' : '🔓'}</button>
  );

  return (
    <>
      <button type="button" className="vi-btn vi-btn-primary ed-shuffle" disabled={locks.colors && locks.fonts} onClick={() => put(shuffleLook(look, locks))}>
        🎲 {e('shuffle')}
      </button>
      <p className="ed-hint">{e('shuffle_hint')}</p>

      <MyLooks />

      <div className="ed-block">
        <div className="ed-field-top"><span className="ed-label">{e('ready_looks')}</span></div>
        <LookGrid value={look} onChoose={(l) => put(l)}>
          <button type="button" className="ed-look is-own" aria-pressed={!look} onClick={() => put(undefined)} style={{ background: own.paper, color: own.ink }}>
            <b>↺</b>
            <span className="ed-look-dots" aria-hidden>{[own.deep, own.accent].map((c) => <i key={c} style={{ background: c }} />)}</span>
            <span className="ed-look-name">{e('as_template')}</span>
          </button>
        </LookGrid>
      </div>

      <div className="ed-block">
        <div className="ed-field-top"><span className="ed-label">{e('colours')}</span>{lock('colors')}</div>
        <div className="ed-wells">
          {PALETTE_KEYS.map((k) => (
            <label key={k}>
              <input
                type="color" value={palette[k]}
                onChange={(ev) => put({ ...look, id: undefined, palette: { ...palette, [k]: ev.target.value } }, `palette.${k}`)}
              />
              <span>{e(`c_${k}` as EdKey)}</span>
            </label>
          ))}
        </div>
        <button type="button" className="vi-btn vi-btn-ghost" onClick={() => file.current?.click()}>📷 {e('from_photo')}</button>
        <input ref={file} type="file" accept={IMAGE_ACCEPT} hidden onChange={(ev) => void readPhoto(ev.target.files?.[0])} />
        {bad && <p className="ed-error" role="alert">{e('from_photo_bad')}</p>}
      </div>

      <div className="ed-block">
        <div className="ed-field-top"><span className="ed-label">{e('fonts')}</span>{lock('fonts')}</div>
        <div className="ed-pairs">
          <button type="button" aria-pressed={!look?.fonts} onClick={() => put({ ...look, fonts: undefined })}>{e('as_template')}</button>
          {FONT_PAIRS.map((p) => (
            <button key={p.key} type="button" aria-pressed={look?.fonts === p.key} onClick={() => put({ ...look, fonts: p.key })}>
              <b style={{ fontFamily: p.display }}>Анвар и Dilnoza</b>
              <span style={{ fontFamily: p.script ?? p.body }}>{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="ed-block">
        <span className="ed-label">{e('mood')}</span>
        <div className="ed-chips">
          {TONES.map((tone) => (
            <button key={tone} type="button" aria-pressed={(look?.tone ?? 'none') === tone} onClick={() => put({ ...look, tone })}>
              <i aria-hidden className="ed-tone" style={{ filter: TONE_FILTER[tone] || undefined }} />{e(`t_${tone}` as EdKey)}
            </button>
          ))}
        </div>
      </div>

      <Slider
        label={e('text_size')} min={0.8} max={1.3} step={0.05} value={layer.textScale ?? 1} show={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => setLayer((l) => ({ ...l, textScale: v === 1 ? undefined : v }), 'textScale')}
      />
    </>
  );
}

export function Slider({ label, min, max, step = 1, value, onChange, show }: {
  label: string; min: number; max: number; step?: number; value: number; onChange: (v: number) => void; show?: (v: number) => string;
}) {
  return (
    <label className="ed-slider">
      <span>{label}</span><output>{show ? show(value) : value}</output>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

// ── Photos ───────────────────────────────────────────────────────────────────

export function PhotosPanel({ pictures, film, chosen, onChoose }: {
  pictures: Picture[]; film: boolean; chosen: string | null; onChoose: (name: string | null) => void;
}) {
  const e = useEd();
  const t = useViT();
  const { template, design, layer, setLayer } = useEditor();
  const picture = pictures.find((p) => p.name === chosen);
  const listed = new Set(pictures.map((p) => p.path).filter(Boolean));
  // Photo fields that hang nowhere until they are filled in — a portrait, a logo.
  const extra = template.fields.filter((f) => f.type === 'image' && !listed.has(f.path));
  const galleries = template.fields.filter((f) => f.type === 'gallery');

  if (picture) {
    return (
      <>
        <button type="button" className="ed-link" onClick={() => onChoose(null)}>← {e('photos')}</button>
        <PhotoTool key={picture.name} picture={picture} />
      </>
    );
  }
  const ownFilm = layer.art?.['film.mp4'];
  const borrow = (from: string | null) => setLayer((l) => ({
    ...l,
    art: from ? artSet(pictures, from) : undefined,
    film: from && pictures.some((p) => p.poster) ? 'off' : undefined,
  }));
  const borrowed = (from: string) => {
    const s = artSet(pictures, from);
    return pictures.length > 0 && pictures.every((p) => layer.art?.[p.name] === s[p.name]);
  };
  return (
    <>
      <p className="ed-hint">{pictures.length ? e('photos_hint') : e('photos_none')}</p>
      {film && (
        <div className="ed-block">
          <span className="ed-label">{e('opening_film')}</span>
          <div className="ed-chips">
            <button type="button" aria-pressed={layer.film !== 'off'} onClick={() => setLayer((l) => ({ ...l, film: undefined }))}>🎬 {e('film_on')}</button>
            <button type="button" aria-pressed={layer.film === 'off'} onClick={() => setLayer((l) => ({ ...l, film: 'off' }))}>🖼 {e('film_off')}</button>
          </div>
          {layer.film !== 'off' && (
            <VideoUploadField
              label={e('own_film')} cta={e('upload_video')} value={ownFilm ?? null} restaurantId="" hint=""
              onChange={(url) => setLayer((l) => {
                const art = { ...l.art };
                if (url) art['film.mp4'] = url; else delete art['film.mp4'];
                return { ...l, art: Object.keys(art).length ? art : undefined };
              })}
            />
          )}
        </div>
      )}
      {pictures.length > 0 && (
        <div className="ed-block">
          <div className="ed-field-top">
            <span className="ed-label">{e('sets')}</span>
            {layer.art && <button type="button" className="ed-link" onClick={() => borrow(null)}>{e('as_template')}</button>}
          </div>
          <p className="ed-hint">{e('sets_hint')}</p>
          <div className="ed-sets">
            {ART_SETS.filter((id) => id !== template.id).map((id) => (
              <button key={id} type="button" aria-pressed={borrowed(id)} onClick={() => borrow(id)}>
                <span className="ed-set-strip" aria-hidden>
                  {ART_LIBRARY.filter((a) => a.template === id).slice(0, 3).map((a) => <img key={a.url} src={a.thumb} alt="" width={100} height={66} loading="lazy" decoding="async" />)}
                </span>
                {t((getTemplateMeta(id)?.nameKey ?? 'templates') as ViKey)}
              </button>
            ))}
          </div>
        </div>
      )}
      {pictures.length > 0 && (
        <div className="ed-block">
          <span className="ed-label">{e('pictures')}</span>
          <div className="ed-library">
            {pictures.map((p) => {
              const now = pictureNow(p, design.config, layer);
              return (
                <button key={p.name} type="button" className={`ed-art${now.changed ? ' is-changed' : ''}`} onClick={() => onChoose(p.name)} aria-label={p.name}>
                  {now.src ? <img src={now.src} alt="" width={120} height={80} loading="lazy" decoding="async" /> : <span aria-hidden>🖼</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {(extra.length > 0 || galleries.length > 0) && (
        <div className="ed-block">
          <span className="ed-label">{e('your_photos')}</span>
          {extra.map((f) => <FieldEditor key={f.key} field={f} />)}
          {galleries.map((f) => <GalleryEditor key={f.key} field={f} />)}
        </div>
      )}
    </>
  );
}

// ── Music and effects ────────────────────────────────────────────────────────

const PRESETS: { key: AdminParticlePreset; icon: string }[] = [
  { key: 'none', icon: '∅' }, { key: 'petals', icon: '🌸' }, { key: 'hearts', icon: '💗' }, { key: 'sparkles', icon: '✨' },
  { key: 'confetti', icon: '🎊' }, { key: 'snow', icon: '❄️' }, { key: 'custom', icon: '🖼' },
];

function Presets({ value, onChange }: { value: AdminParticlePreset; onChange: (p: AdminParticlePreset) => void }) {
  const e = useEd();
  const t = useViT();
  return (
    <div className="ed-chips">
      {PRESETS.map((p) => (
        <button key={p.key} type="button" aria-pressed={value === p.key} onClick={() => onChange(p.key)}>
          <span aria-hidden>{p.icon}</span> {p.key === 'custom' ? e('own_picture') : t(`prt_${p.key}` as ViKey)}
        </button>
      ))}
    </div>
  );
}

/** Shared by the falling and the trailing particles: the picture or the colour. */
function Dye({ value, onChange }: { value: AdminParticles | AdminTrail; onChange: (patch: { src?: string; color?: string }, tag?: string) => void }) {
  const e = useEd();
  if (value.preset === 'custom') {
    return <PhotoUploadField cta={e('upload')} hint="" value={value.src || null} onChange={(url) => onChange({ src: url ?? '' })} restaurantId="" height={96} />;
  }
  return (
    <label className="ed-inline">
      <span>{e('own_colour')}</span>
      <input type="color" value={value.color || '#e8c76a'} onChange={(ev) => onChange({ color: ev.target.value }, 'colour')} />
      {value.color && <button type="button" className="ed-link" onClick={() => onChange({ color: undefined })}>{e('as_template')}</button>}
    </label>
  );
}

function OpeningBlock() {
  const e = useEd();
  const { layer, lang, setLayer } = useEditor();
  const now = layer.opening;
  return (
    <div className="ed-block">
      <span className="ed-label">{e('opening')}</span>
      <div className="ed-tiles">
        <button type="button" aria-pressed={!now} onClick={() => setLayer((l) => ({ ...l, opening: undefined }))}><span aria-hidden>—</span>{e('op_own')}</button>
        {OPENINGS.map((k) => (
          <button key={k} type="button" aria-pressed={now?.kind === k} onClick={() => setLayer((l) => ({ ...l, opening: { ...l.opening, kind: k } }))}>
            <i className="ed-opening" data-k={k} aria-hidden />{e(`op_${k}` as EdKey)}
          </button>
        ))}
      </div>
      <p className="ed-hint">{e('opening_hint')}</p>
      {now && now.kind !== 'none' && (
        <label className="ed-field">
          <span className="ed-label">{e('op_words')}</span>
          <input
            className="vi-input" value={now.text?.[lang] ?? ''} placeholder={e('op_words_hint')}
            onChange={(ev) => {
              const text = { ...now.text };
              if (ev.target.value) text[lang] = ev.target.value; else delete text[lang];
              setLayer((l) => ({ ...l, opening: { kind: now.kind, text: Object.keys(text).length ? text : undefined } }), `opening.${lang}`);
            }}
          />
        </label>
      )}
      <span className="ed-label">{e('page_motion')}</span>
      <div className="ed-chips">
        {([['calm', 'calm'], [undefined, 'own'], ['lively', 'lively']] as const).map(([v, k]) => (
          <button key={k} type="button" aria-pressed={layer.motion === v} onClick={() => setLayer((l) => ({ ...l, motion: v }))}>{e(`pm_${k}` as EdKey)}</button>
        ))}
      </div>
      <p className="ed-hint">{e('pm_hint')}</p>
    </div>
  );
}

export function EffectsPanel() {
  const e = useEd();
  const t = useViT();
  const { template, design, layer, set, setLayer } = useEditor();
  const music = template.fields.filter((f) => f.type === 'audio');
  const p: AdminParticles = layer.particles ?? { preset: 'none' };
  const tr: AdminTrail = layer.trail ?? { preset: 'none' };
  const fall = (patch: Partial<AdminParticles>, tag?: string) => setLayer((l) => {
    const next = { ...(l.particles ?? { preset: 'none' as const }), ...patch };
    return { ...l, particles: next.preset === 'none' ? undefined : next };
  }, tag && `fall.${tag}`);
  const trail = (patch: Partial<AdminTrail>, tag?: string) => setLayer((l) => {
    const next = { ...(l.trail ?? { preset: 'none' as const }), ...patch };
    return { ...l, trail: next.preset === 'none' ? undefined : next };
  }, tag && `trail.${tag}`);

  return (
    <>
      <OpeningBlock />
      {music.map((f) => {
        const v = getPath(design.config, f.path);
        return (
          <div key={f.key} className="ed-block">
            <span className="ed-label">🎵 {t(f.labelKey as ViKey)}</span>
            <AudioUploadField cta={e('upload_music')} value={typeof v === 'string' ? v : null} onChange={(url) => set(f.path, url ?? '')} restaurantId="" />
          </div>
        );
      })}
      <div className="ed-block">
        <span className="ed-label">{e('falling')}</span>
        <Presets value={p.preset} onChange={(preset) => fall({ preset })} />
        {p.preset !== 'none' && (
          <>
            <Dye value={p} onChange={fall} />
            <Slider label={e('amount')} min={5} max={120} value={p.count ?? 40} onChange={(count) => fall({ count }, 'count')} />
            <Slider label={e('size')} min={6} max={48} value={p.size ?? 14} onChange={(size) => fall({ size }, 'size')} />
            <Slider label={e('speed')} min={0.2} max={3} step={0.1} value={p.speed ?? 1} onChange={(speed) => fall({ speed }, 'speed')} />
            <Switch label={e('only_scroll')} on={p.mode === 'scroll'} onChange={(on) => fall({ mode: on ? 'scroll' : 'always' })} />
          </>
        )}
      </div>
      <div className="ed-block">
        <span className="ed-label">{e('trail')}</span>
        <Presets value={tr.preset} onChange={(preset) => trail({ preset })} />
        {tr.preset !== 'none' && (
          <>
            <Dye value={tr} onChange={trail} />
            <Slider label={e('amount')} min={1} max={6} value={tr.density ?? 2} onChange={(density) => trail({ density }, 'density')} />
            <Slider label={e('size')} min={6} max={48} value={tr.size ?? 14} onChange={(size) => trail({ size }, 'size')} />
          </>
        )}
      </div>
    </>
  );
}
