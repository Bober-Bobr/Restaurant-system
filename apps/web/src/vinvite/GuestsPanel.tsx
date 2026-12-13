import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { vinviteService, type InviteRsvp, type TelegramStatus } from './api';
import { useViT } from './i18n';

const panelLabel: React.CSSProperties = {
  fontSize: 11, color: 'var(--vi-muted)', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase',
};

// ── Guest responses (RSVP dashboard) ─────────────────────────────────────────
export function GuestsPanel({ projectId }: { projectId: string }) {
  const t = useViT();
  const queryClient = useQueryClient();
  const rsvpsQuery = useQuery({ queryKey: ['vi-rsvps', projectId], queryFn: () => vinviteService.listRsvps(projectId) });
  const removeMutation = useMutation({
    mutationFn: (rsvpId: string) => vinviteService.removeRsvp(projectId, rsvpId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['vi-rsvps', projectId] }),
  });

  const rsvps = rsvpsQuery.data ?? [];
  const coming = rsvps.filter((r) => r.attending);
  const totalGuests = coming.reduce((sum, r) => sum + r.guests, 0);

  if (rsvpsQuery.isLoading) {
    return <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}><span className="vi-spinner" /></div>;
  }

  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      {/* Totals */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <Stat label={t('will_come')} value={String(coming.length)} color="#4ade80" />
        <Stat label={t('wont_come')} value={String(rsvps.length - coming.length)} color="#f87171" />
        <Stat label={t('guests_lbl')} value={String(totalGuests)} color="var(--vi-accent)" />
      </div>

      {/* Telegram forwarding */}
      <TelegramPanel projectId={projectId} />

      {rsvps.length === 0 ? (
        <div style={{ padding: '52px 20px', textAlign: 'center', color: 'var(--vi-muted)', borderRadius: 14, background: 'var(--vi-card)', border: '1px solid var(--vi-border)' }}>
          <div style={{ fontSize: 38, marginBottom: 10 }}>💌</div>
          {t('no_rsvp')}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {rsvps.map((r) => <RsvpCard key={r.id} rsvp={r} onDelete={() => removeMutation.mutate(r.id)} />)}
        </div>
      )}
    </div>
  );
}

// ── Telegram RSVP forwarding: code / QR / deep link + connected chats ────────
// Collapsed to a single row until opened; the status query runs only then
// (opening for the first time also generates the project's code).
function TelegramPanel({ projectId }: { projectId: string }) {
  const t = useViT();
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState('');
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    queryKey: ['vi-telegram', projectId],
    queryFn: () => vinviteService.telegramStatus(projectId),
    enabled: open,
  });
  const status: TelegramStatus | undefined = statusQuery.data;

  useEffect(() => {
    if (status?.link) QRCode.toDataURL(status.link, { margin: 1, width: 220 }).then(setQr).catch(() => setQr(''));
    else setQr('');
  }, [status?.link]);

  const rotateMutation = useMutation({
    mutationFn: () => vinviteService.telegramRotate(projectId),
    onSuccess: (data) => queryClient.setQueryData(['vi-telegram', projectId], data),
  });
  const removeMutation = useMutation({
    mutationFn: (linkId: string) => vinviteService.telegramRemoveLink(projectId, linkId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['vi-telegram', projectId] }),
  });

  const card: React.CSSProperties = { padding: 14, borderRadius: 14, background: 'var(--vi-card)', border: '1px solid var(--vi-border)' };
  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: 'var(--vi-text)' }}
      >
        <span style={{ fontSize: 18 }}>✈</span>
        <strong style={{ fontSize: 14 }}>{t('tg_connect')}</strong>
        <span style={{ marginLeft: 'auto', color: 'var(--vi-muted)', fontSize: 13 }}>{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div style={{ marginTop: 14 }}>
          {statusQuery.isLoading && <div style={{ display: 'flex', justifyContent: 'center', padding: 20 }}><span className="vi-spinner" /></div>}
          {status && status.enabled === false && (
            <p style={{ margin: 0, color: 'var(--vi-muted)', fontSize: 13, lineHeight: 1.6 }}>{t('tg_disabled')}</p>
          )}
          {status && status.enabled && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, color: 'var(--vi-muted)', fontSize: 13, lineHeight: 1.6 }}>{t('tg_howto')}</p>

              <div style={{ ...card, textAlign: 'center', background: 'var(--vi-bg-soft)' }}>
                <div style={{ ...panelLabel, marginBottom: 8 }}>{t('tg_your_code')}</div>
                <div
                  onClick={() => status.code && navigator.clipboard?.writeText(status.code)}
                  title={t('copy_link')}
                  style={{ fontSize: 28, fontWeight: 800, letterSpacing: '0.3em', color: 'var(--vi-accent)', fontFamily: 'ui-monospace, monospace', cursor: 'pointer' }}
                >{status.code}</div>
                {qr && <img src={qr} alt="" style={{ width: 170, height: 170, margin: '12px auto 0', borderRadius: 10, background: '#fff', padding: 6 }} />}
                {status.link && (
                  <div style={{ marginTop: 10 }}>
                    <a href={status.link} target="_blank" rel="noopener noreferrer" className="vi-btn vi-btn-primary" style={{ display: 'inline-block', fontSize: 13, textDecoration: 'none' }}>{t('tg_open_bot')}</a>
                  </div>
                )}
              </div>

              <div>
                <div style={{ ...panelLabel, marginBottom: 8 }}>{t('tg_connected')} · {status.links?.length ?? 0}</div>
                {(status.links?.length ?? 0) === 0 ? (
                  <p style={{ margin: 0, color: 'var(--vi-muted)', fontSize: 13 }}>{t('tg_none')}</p>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {status.links!.map((l) => (
                      <div key={l.id} style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 14px' }}>
                        <span style={{ color: 'var(--vi-text)', fontSize: 13 }}>{l.firstName || (l.username ? '@' + l.username : l.chatId)}{l.username && l.firstName ? ' · @' + l.username : ''}</span>
                        <button type="button" onClick={() => removeMutation.mutate(l.id)} className="vi-btn vi-btn-ghost" style={{ fontSize: 12, padding: '5px 12px' }}>{t('delete')}</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => { if (confirm(t('tg_rotate_confirm'))) rotateMutation.mutate(); }}
                className="vi-btn vi-btn-ghost"
                style={{ fontSize: 12, justifySelf: 'start', alignSelf: 'flex-start' }}
                disabled={rotateMutation.isPending}
              >↻ {t('tg_rotate')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{ flex: '1 1 120px', padding: '14px 16px', borderRadius: 14, background: 'var(--vi-card)', border: '1px solid var(--vi-border)' }}>
      <div style={{ fontSize: 24, fontWeight: 800, color }}>{value}</div>
      <div style={{ ...panelLabel, marginTop: 4 }}>{label}</div>
    </div>
  );
}

function RsvpCard({ rsvp, onDelete }: { rsvp: InviteRsvp; onDelete: () => void }) {
  const t = useViT();
  return (
    <div style={{ padding: 14, borderRadius: 14, background: 'var(--vi-card)', border: '1px solid var(--vi-border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <strong style={{ color: 'var(--vi-text)', fontSize: 14.5 }}>{rsvp.guestName}</strong>
        <span style={{
          fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 999,
          background: rsvp.attending ? 'rgba(74,222,128,0.14)' : 'rgba(248,113,113,0.14)',
          color: rsvp.attending ? '#15803d' : 'var(--vi-danger)',
        }}>
          {rsvp.attending ? `✓ ${t('will_come')}` : `✕ ${t('wont_come')}`}
        </span>
        {rsvp.attending && (
          <span style={{ fontSize: 12, color: 'var(--vi-muted)' }}>{t('guests_lbl')}: {rsvp.guests}</span>
        )}
        <span style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--vi-muted)' }}>{new Date(rsvp.createdAt).toLocaleString()}</span>
        <button type="button" className="vi-btn vi-btn-danger" style={{ fontSize: 11, padding: '4px 9px' }} onClick={onDelete}>×</button>
      </div>
      {rsvp.dietary && (
        <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--vi-text)' }}>
          <span style={{ color: 'var(--vi-muted)' }}>{t('special_lbl')}:</span> {rsvp.dietary}
        </p>
      )}
      {rsvp.message && (
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--vi-text)', fontStyle: 'italic' }}>
          <span style={{ color: 'var(--vi-muted)', fontStyle: 'normal' }}>{t('message_lbl')}:</span> «{rsvp.message}»
        </p>
      )}
    </div>
  );
}
