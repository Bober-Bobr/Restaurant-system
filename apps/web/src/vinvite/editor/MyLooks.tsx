import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DesignTheme } from '../../services/designTemplate.service';
import { vinviteService } from '../api';
import { getFontPair } from '../design/fontPairs';
import { isWearing, putOnLook, readLook, takeLook, type SavedLook } from '../design/myLooks';
import { useViT, type ViKey } from '../i18n';
import { useEditor } from './context';
import { useEd } from './strings';

// ── My looks: designs of one's own, kept for the next invitation ─────────────

const KEY = ['vi-looks'];

function useMyLooks() {
  const { data = [], isError } = useQuery({ queryKey: KEY, queryFn: () => vinviteService.listTemplates(), staleTime: 60_000 });
  const mine = data.map((row) => ({ id: row.id, name: row.name, look: readLook(row.theme) })).filter((x): x is { id: string; name: string; look: SavedLook } => !!x.look);
  return { mine, isError };
}

/** The tiles alone, for a grid that has others in it. */
export function MyLookTiles({ onRemove }: { onRemove?: (id: string, name: string) => void }) {
  const t = useViT();
  const { template, layer, setLayer } = useEditor();
  const { mine } = useMyLooks();
  return (
    <>
      {mine.map(({ id, name, look }) => (
        <div key={id} className="ed-mylook">
          <button
            type="button" className="ed-look" aria-pressed={isWearing(layer, look, template)} onClick={() => setLayer((l) => putOnLook(l, look, template))}
            style={{ background: look.palette.paper, color: look.palette.ink }}
          >
            <b style={{ fontFamily: getFontPair(look.layer.look?.fonts)?.display }}>Аа</b>
            <span className="ed-look-dots" aria-hidden>{[look.palette.deep, look.palette.accent, look.palette.accent2].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
            <span className="ed-look-name">{name}</span>
          </button>
          {onRemove && <button type="button" className="ed-mylook-x" aria-label={`${t('delete')}: ${name}`} title={t('delete')} onClick={() => onRemove(id, name)}>✕</button>}
        </div>
      ))}
    </>
  );
}

export function MyLooks() {
  const e = useEd();
  const t = useViT();
  const client = useQueryClient();
  const { template, layer } = useEditor();
  const { mine, isError } = useMyLooks();
  const [name, setName] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: KEY });

  const save = useMutation({
    mutationFn: (title: string) => vinviteService.createTemplate({ name: title, theme: takeLook(layer, template) as unknown as DesignTheme }),
    onSuccess: () => { setName(null); return refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => vinviteService.removeTemplate(id), onSettled: refresh });

  const elsewhere = mine.some((m) => m.look.templateId !== template.id);
  const changed = Object.keys(layer).length > 0;
  // First in the panel, so it keeps out of the way until it can be of use.
  if (!changed && !mine.length && !isError) return null;
  return (
    <div className="ed-block">
      <span className="ed-label">{e('my_looks')}</span>
      {mine.length > 0 && (
        <div className="ed-looks">
          <MyLookTiles onRemove={(id, title) => { if (window.confirm(e('my_look_remove', { name: title }))) remove.mutate(id); }} />
        </div>
      )}
      {elsewhere && <p className="ed-hint">{e('my_look_other')}</p>}
      {name === null ? (
        <button type="button" className="vi-btn vi-btn-ghost" disabled={!changed} onClick={() => { save.reset(); setName(t(template.nameKey as ViKey)); }}>＋ {e('my_look_save')}</button>
      ) : (
        <form className="ed-row ed-mylook-form" onSubmit={(ev) => { ev.preventDefault(); if (name.trim() && !save.isPending) save.mutate(name.trim()); }}>
          <input
            className="vi-input" autoFocus maxLength={60} value={name} aria-label={e('my_look_name')} placeholder={e('my_look_name')}
            onFocus={(ev) => ev.target.select()} onChange={(ev) => setName(ev.target.value)}
            onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); setName(null); } }}
          />
          <button type="submit" className="vi-btn vi-btn-primary" disabled={!name.trim() || save.isPending}>{save.isPending ? t('saving') : t('save')}</button>
        </form>
      )}
      {!mine.length && changed && <p className="ed-hint">{e('my_look_hint')}</p>}
      {(save.isError || remove.isError || isError) && <p className="ed-error" role="alert">{e(isError ? 'my_look_load_failed' : 'save_failed')}</p>}
    </div>
  );
}
