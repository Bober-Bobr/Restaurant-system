import { useState } from 'react';
import { LinkQrButton } from '../../components/LinkQrButton';
import { translate } from '../../utils/translate';
import { buildInviteSiteUrl, inviteDomain } from '../../utils/subdomain';
import { useViT } from '../i18n';
import { useVInviteStore } from '../store';
import { useEd } from './strings';

export type PublishState = {
  slug: string;
  setSlug: (v: string) => void;
  /** What will really be used: lower case, dashes, no spaces. */
  finalSlug: string;
  /** null while unknown — too short, or still being asked. */
  slugFree: boolean | null;
  isPublished: boolean;
  setPublished: (v: boolean) => void;
};

/** Everything about the link, in the one place it is wanted: when sending it. */
export function PublishMenu({ p }: { p: PublishState }) {
  const e = useEd();
  const t = useViT();
  const locale = useVInviteStore((s) => s.locale);
  const [copied, setCopied] = useState(false);
  const url = p.finalSlug ? buildInviteSiteUrl(p.finalSlug) : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* no clipboard */ }
  };
  return (
    <div className="ed-publish">
      <strong>{p.isPublished ? `✓ ${e('publish_live')}` : e('publish_title')}</strong>
      <label className="ed-field">
        <span className="ed-label">{e('address')}</span>
        <span className="ed-address" data-bad={p.slugFree === false || undefined}>
          <span>{inviteDomain()}/</span>
          <input value={p.slug} onChange={(ev) => p.setSlug(ev.target.value)} placeholder="aziz-malika" spellCheck={false} autoCapitalize="off" aria-label={e('address')} />
        </span>
        <span className="ed-hint" data-state={p.slugFree === false ? 'bad' : p.slugFree ? 'ok' : undefined}>
          {p.slugFree === false ? `✕ ${t('link_taken')}` : p.slugFree && p.finalSlug ? `✓ ${t('link_free')}` : e('address_hint')}
        </span>
      </label>
      <button
        type="button" className={`vi-btn ${p.isPublished ? 'vi-btn-ghost' : 'vi-btn-primary'}`}
        disabled={!p.finalSlug || p.slugFree === false} onClick={() => p.setPublished(!p.isPublished)}
      >
        {p.isPublished ? t('unpublish') : t('publish')}
      </button>
      {p.isPublished && url && (
        <div className="ed-row">
          <button type="button" className="vi-btn vi-btn-primary" onClick={() => void copy()}>{copied ? `✓ ${t('copied')}` : t('copy_link')}</button>
          <LinkQrButton url={url} filename={p.finalSlug} t={(k) => translate(k, locale)} />
          <a className="vi-btn vi-btn-ghost" href={url} target="_blank" rel="noreferrer">{e('open')} ↗</a>
        </div>
      )}
    </div>
  );
}
