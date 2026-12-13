import { useMemo, useRef, useState } from 'react';
import { VideoUploadField } from '../../components/VideoUploadField';
import { photoService } from '../../services/photo.service';
import { IMAGE_ACCEPT } from '../../utils/uploadFormats';
import { FACES, getFontPair } from '../design/fontPairs';
import { ownPalette } from '../design/recolor';
import { STICKERS, STICKER_GROUPS, type StickerGroup } from '../design/stickers';
import { useViT } from '../i18n';
import { PHOTO_SHAPES, ROLE_COLOURS, type AdminElement, type AdminLayer, type Drawing } from '../templates/types';
import { useEditor } from './context';
import { LINES, addFilm, addLine, addPicture, addSticker, copyExtra, dropExtra, patchExtra, restack, sampleOf, type LineKind, type Spot } from './extras';
import { Labelled } from './fields';
import { Library } from './PhotoTool';
import { Slider, usePairFaces } from './panels';
import { write } from './sectionOps';
import { useEd, type EdKey } from './strings';

// ── Add: what can be laid over the invitation ────────────────────────────────

export function Draw({ d, size = 44, a = 'var(--vi-accent)', b = 'var(--vi-ring)' }: { d: Drawing; size?: number; a?: string; b?: string }) {
  return (
    <svg viewBox={`0 0 ${d.w} ${d.h}`} width={size} height={size} aria-hidden>
      {d.parts.map((p, i) => (
        <path
          key={i} d={p.d} opacity={p.o} fill={p.s ? 'none' : p.b ? b : a} stroke={p.s ? (p.b ? b : a) : undefined}
          strokeWidth={p.s} strokeLinecap="round" strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

export function AddPanel({ spot, onAdded }: { spot: () => Spot; onAdded: (id: string) => void }) {
  const e = useEd();
  const { layer, lang, setLayer } = useEditor();
  usePairFaces();
  const [group, setGroup] = useState<StickerGroup>('flowers');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const put = (make: (l: AdminLayer) => { layer: AdminLayer; id: string }) => {
    const made = make(layer);
    setLayer(() => made.layer);
    onAdded(made.id);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setFailed(false);
    try {
      const [url] = await photoService.uploadPhotos('invitation', [f], undefined, '');
      if (url) put((l) => addPicture(l, spot(), url)); else setFailed(true);
    } catch { setFailed(true); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };
  const display = getFontPair(layer.look?.fonts)?.display ?? "'Playfair Display', Georgia, serif";

  return (
    <>
      <p className="ed-hint">{e('add_hint')}</p>
      <div className="ed-block">
        <span className="ed-label">{e('f_text')}</span>
        <div className="ed-lines">
          {(Object.keys(LINES) as LineKind[]).map((k) => (
            <button
              key={k} type="button" onClick={() => put((l) => addLine(l, spot(), k))}
              style={{ fontFamily: k === 'heading' ? display : FACES.find((f) => f.key === LINES[k].font)?.stack, fontSize: { heading: 23, hand: 23, note: 15 }[k] }}
            >{LINES[k].text[lang]}</button>
          ))}
        </div>
      </div>
      <div className="ed-block">
        <span className="ed-label">{e('stickers')}</span>
        <div className="ed-chips">
          {STICKER_GROUPS.map((g) => <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>{e(`st_${g}` as EdKey)}</button>)}
        </div>
        <div className="ed-stickers">
          {STICKERS.filter((x) => x.group === group).map((x) => (
            <button key={x.key} type="button" onClick={() => put((l) => addSticker(l, spot(), x))} aria-label={x.key}><Draw d={x.drawing} /></button>
          ))}
        </div>
      </div>
      <div className="ed-block">
        <span className="ed-label">{e('f_photo')}</span>
        <button type="button" className="vi-btn vi-btn-ghost" disabled={busy} onClick={() => file.current?.click()}>🖼 {busy ? e('uploading') : e('upload')}</button>
        <input ref={file} type="file" accept={IMAGE_ACCEPT} hidden onChange={(ev) => void upload(ev.target.files?.[0])} />
        {failed && <p className="ed-error" role="alert">{e('upload_failed')}</p>}
        <Library first={6} onChoose={(url) => put((l) => addPicture(l, spot(), url))} />
      </div>
      <div className="ed-block">
        <span className="ed-label">{e('b_video')}</span>
        <VideoUploadField cta={e('upload_video')} hint="" value={null} onChange={(url) => { if (url) put((l) => addFilm(l, spot(), url)); }} restaurantId="" height={92} />
      </div>
    </>
  );
}

// ── The controls of one, beside it ───────────────────────────────────────────

const MOVES: NonNullable<AdminElement['anim']>[] = ['none', 'fade-in', 'float', 'pulse', 'spin'];

export function ExtraEditor({ id, onGone, onChoose }: { id: string; onGone: () => void; onChoose: (id: string) => void }) {
  const e = useEd();
  const t = useViT();
  const { layer, lang, setLayer } = useEditor();
  const [more, setMore] = useState(false);
  const el = layer.elements?.find((x) => x.id === id);
  if (!el) return null;
  const put = (patch: Partial<AdminElement>, tag?: string) => setLayer((l) => patchExtra(l, id, patch), tag && `extra.${id}.${tag}`);
  const twoColours = el.type === 'sticker' && el.drawing?.parts.some((p) => p.b);

  return (
    <>
      {el.type === 'text' && (
        <Labelled label={e('f_text')}>
          <textarea
            className="vi-input" rows={2} autoFocus value={el.text?.[lang] ?? ''} aria-label={e('f_text')}
            placeholder={Object.values(el.text ?? {}).find(Boolean)}
            onChange={(ev) => put({ text: write(el.text, sampleOf(el.text), lang, ev.target.value) }, `text.${lang}`)}
          />
        </Labelled>
      )}
      {el.type === 'text' && (
        <div className="ed-faces">
          <button type="button" aria-pressed={!el.font || el.font === 'display'} onClick={() => put({ font: 'display' })}>{e('face_own')}</button>
          <button type="button" aria-pressed={el.font === 'body'} onClick={() => put({ font: 'body' })}>{e('face_body')}</button>
          {FACES.map((f) => <button key={f.key} type="button" aria-pressed={el.font === f.key} onClick={() => put({ font: f.key })} style={{ fontFamily: f.stack }}>{f.label}</button>)}
        </div>
      )}
      {(el.type === 'text' || el.type === 'sticker') && <Colours value={el.colour} onChange={(colour, tag) => put({ colour }, tag ? 'colour' : undefined)} />}
      {twoColours && <Colours value={el.colour2} onChange={(colour2, tag) => put({ colour2 }, tag ? 'colour2' : undefined)} />}
      {el.type === 'photo' && el.col && (
        <div className="ed-chips">
          {PHOTO_SHAPES.map((s) => <button key={s} type="button" aria-pressed={el.shape === s} onClick={() => put({ shape: s })}>{e(`ps_${s}` as EdKey)}</button>)}
        </div>
      )}
      {more && (
        <>
          <Slider label={e('opacity')} min={0.1} max={1} step={0.05} value={el.opacity ?? 1} show={(v) => `${Math.round(v * 100)}%`} onChange={(opacity) => put({ opacity }, 'opacity')} />
          {el.type === 'text' && (
            <div className="ed-chips">
              {(['left', 'center', 'right'] as const).map((a) => <button key={a} type="button" aria-pressed={(el.align ?? 'center') === a} onClick={() => put({ align: a })}>{e(`al_${a}` as EdKey)}</button>)}
            </div>
          )}
          <span className="ed-label">{e('movement')}</span>
          <div className="ed-chips">
            {MOVES.map((m) => <button key={m} type="button" aria-pressed={(el.anim ?? 'none') === m} onClick={() => put({ anim: m })}>{e(`mv_${m.replace('-', '_')}` as EdKey)}</button>)}
          </div>
        </>
      )}
      <div className="ed-tools">
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more} title={e('more')} aria-label={e('more')}>⚙</button>
        <button type="button" onClick={() => setLayer((l) => restack(l, id, 'front'))} title={e('to_front')} aria-label={e('to_front')}>⤒</button>
        <button type="button" onClick={() => setLayer((l) => restack(l, id, 'back'))} title={e('to_back')} aria-label={e('to_back')}>⤓</button>
        <button type="button" onClick={() => { const made = copyExtra(layer, id); if (made) { setLayer(() => made.layer); onChoose(made.id); } }} title={e('duplicate')} aria-label={e('duplicate')}>⧉</button>
        <button type="button" className="is-danger" onClick={() => { onGone(); setLayer((l) => dropExtra(l, id)); }} title={t('delete')} aria-label={t('delete')}>🗑</button>
      </div>
    </>
  );
}

export function Colours({ value, onChange }: { value: string | undefined; onChange: (v: string, dragging?: boolean) => void }) {
  const e = useEd();
  const { template, layer } = useEditor();
  const own = value?.startsWith('#') ? value : undefined;
  const looks = useMemo(() => layer.look?.palette ?? ownPalette(template.html), [layer.look?.palette, template]);
  return (
    <div className="ed-dyes">
      {ROLE_COLOURS.map((r) => (
        <button key={r} type="button" aria-pressed={value === r} onClick={() => onChange(r)} title={e(`c_${r}` as EdKey)} aria-label={e(`c_${r}` as EdKey)}>
          <i style={{ background: looks[r] }} />
        </button>
      ))}
      <label title={e('b_colour')} data-on={own ? '' : undefined}><input type="color" value={own ?? '#c9a96a'} onChange={(ev) => onChange(ev.target.value, true)} aria-label={e('b_colour')} /></label>
    </div>
  );
}
