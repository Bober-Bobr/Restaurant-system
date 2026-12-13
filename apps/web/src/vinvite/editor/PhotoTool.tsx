import { useMemo, useRef, useState } from 'react';
import { photoService } from '../../services/photo.service';
import { IMAGE_ACCEPT } from '../../utils/uploadFormats';
import { ART_LIBRARY, pictureNow, type Picture } from '../design/pictures';
import { clamp } from '../design/color';
import { useEditor } from './context';
import { useEd } from './strings';

// ── One picture: replace it, frame it, put it back ───────────────────────────

export function PhotoTool({ picture }: { picture: Picture }) {
  const e = useEd();
  const { design, layer, set, setLayer } = useEditor();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const now = pictureNow(picture, design.config, layer);

  const choose = (url: string | undefined) => {
    // A picture the form already has a field for is kept in that field, so the
    // two can never disagree about what hangs there.
    // Putting the original back also takes it out of a borrowed set.
    if (picture.path) set(picture.path, url ?? '');
    if (picture.path && (url || !layer.art?.[picture.name])) return;
    setLayer((l) => {
      const art = { ...l.art };
      if (url) art[picture.name] = url; else delete art[picture.name];
      // The film begins on the template's own opening picture, so over another
      // one it would play the old scene to every guest — and not here, where
      // films are held still. Replacing the picture therefore stops the film.
      return { ...l, art: Object.keys(art).length ? art : undefined, ...(picture.poster ? { film: url ? 'off' as const : undefined } : {}) };
    });
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setFailed(false);
    try {
      const [url] = await photoService.uploadPhotos('invitation', [file], undefined, '');
      if (url) choose(url); else setFailed(true);
    } catch { setFailed(true); } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="ed-phototool">
      <FocusBox name={picture.name} src={now.src} />
      <div className="ed-row">
        <button type="button" className="vi-btn vi-btn-primary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? e('uploading') : e('upload')}
        </button>
        {now.changed && <button type="button" className="vi-btn vi-btn-ghost" onClick={() => choose(undefined)}>{e('put_back')}</button>}
        <input ref={input} type="file" accept={IMAGE_ACCEPT} hidden onChange={(ev) => void upload(ev.target.files?.[0])} />
      </div>
      {failed && <p className="ed-error" role="alert">{e('upload_failed')}</p>}
      <Library onChoose={choose} first={12} />
    </div>
  );
}

/** The studio's own pictures, to hang anywhere. */
export function Library({ onChoose, first }: { onChoose: (url: string) => void; first: number }) {
  const e = useEd();
  const { template } = useEditor();
  const [all, setAll] = useState(false);
  // This template's neighbours first would be a list of pictures it already
  // shows; the others are what makes it look like something else.
  const library = useMemo(
    () => [...ART_LIBRARY].sort((a, b) => Number(a.template === template.id) - Number(b.template === template.id)),
    [template.id],
  );
  return (
    <>
      <span className="ed-label">{e('library')}</span>
      <div className="ed-library">
        {(all ? library : library.slice(0, first)).map((a) => (
          <button key={a.url} type="button" onClick={() => onChoose(a.url)} className="ed-art" aria-label={`${a.template} ${a.name}`}>
            <img src={a.thumb} alt="" width={120} height={80} loading="lazy" decoding="async" />
          </button>
        ))}
      </div>
      {!all && <button type="button" className="ed-link" onClick={() => setAll(true)}>{e('more')} ({library.length - first})</button>}
    </>
  );
}

/** The picture, with a dot on the part that must not be cropped away. */
function FocusBox({ name, src }: { name: string; src: string | undefined }) {
  const e = useEd();
  const { layer, setLayer } = useEditor();
  const at = layer.focus?.[name] ?? { x: 50, y: 50 };
  const put = (ev: React.PointerEvent<HTMLElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const x = Math.round(clamp(((ev.clientX - r.left) / r.width) * 100, 0, 100));
    const y = Math.round(clamp(((ev.clientY - r.top) / r.height) * 100, 0, 100));
    setLayer((l) => ({ ...l, focus: { ...l.focus, [name]: { x, y } } }), `focus.${name}`);
  };
  if (!src) return null;
  return (
    <div>
      <div
        className="ed-focus" role="slider" tabIndex={0} aria-label={e('in_view')} aria-valuetext={`${at.x}% ${at.y}%`} aria-valuenow={at.y}
        onPointerDown={(ev) => { ev.currentTarget.setPointerCapture(ev.pointerId); put(ev); }}
        onPointerMove={(ev) => { if (ev.buttons) put(ev); }}
        onKeyDown={(ev) => {
          const by = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[ev.key];
          if (!by) return;
          ev.preventDefault();
          setLayer((l) => ({ ...l, focus: { ...l.focus, [name]: { x: clamp(at.x + by[0]!, 0, 100), y: clamp(at.y + by[1]!, 0, 100) } } }), `focus.${name}`);
        }}
      >
        <img src={src} alt="" draggable={false} />
        <i style={{ left: `${at.x}%`, top: `${at.y}%` }} aria-hidden />
      </div>
      <p className="ed-hint">{e('in_view_hint')}</p>
    </div>
  );
}
