import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { formatSum, groupDigits, parseSumToTiyin } from '../../utils/currency';
import { adjustmentProblem, nextTotalCents } from '../../utils/invoiceAdjust';
import type { TranslationKey } from '../../utils/translate';
import { MoneyInput } from '../ui/MoneyInput';

export type AdjustStart = { dir: 'up' | 'down'; amountCents: number; reason: string };

/**
 * "Change the total" of a booking's invoice, up or down, with the reason.
 *
 * One editor for the Invoices page and the expense ledger: both change the same
 * invoice, so they must ask the same questions and refuse the same things. The
 * server checks again (EventService.addAdjustment).
 */
export const AdjustTotal = ({ totalCents, paidCents, start, save, onSaved, onClose, t }: {
  totalCents: number;
  paidCents: number;
  /** What the editor opens on, e.g. rounding down to the million. */
  start?: AdjustStart;
  save: (amountCents: number, comment: string) => Promise<unknown>;
  onSaved: () => void;
  onClose: () => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) => {
  const [dir, setDir] = useState<'up' | 'down'>(start?.dir ?? 'up');
  const [amount, setAmount] = useState(start ? groupDigits(String(Math.round(start.amountCents / 100))) : '');
  const [reason, setReason] = useState(start?.reason ?? '');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: ({ amountCents, comment }: { amountCents: number; comment: string }) => save(amountCents, comment),
    onSuccess: onSaved,
    onError: (failure: unknown) => {
      const response = (failure as { response?: { data?: { message?: string } } })?.response;
      setError(response?.data?.message || t('inv_adjust_failed'));
    },
  });

  const cents = parseSumToTiyin(amount) ?? 0;
  const signed = dir === 'up' ? cents : -cents;

  const submit = () => {
    const problem = adjustmentProblem(totalCents, paidCents, signed, reason);
    if (problem === 'reason') { setError(t('inv_adjust_reason_needed')); return; }
    if (problem === 'below_paid') { setError(t('inv_adjust_below_paid', { amount: formatSum(paidCents) })); return; }
    if (problem === 'negative') { setError(t('inv_adjust_below_zero')); return; }
    if (problem) return;
    setError(null);
    mutation.mutate({ amountCents: signed, comment: reason.trim() });
  };

  return (
    <div className="inv-adj-editor" role="group" aria-label={t('inv_adjust')}>
      <div className="inv-adj-dirs" role="radiogroup" aria-label={t('inv_adjust')}>
        {(['up', 'down'] as const).map((one) => (
          <button key={one} type="button" role="radio" aria-checked={dir === one}
            className={`inv-adj-dir${dir === one ? ' is-on' : ''}`}
            onClick={() => { setDir(one); setError(null); }}>
            {one === 'up' ? `↑ ${t('inv_adjust_up')}` : `↓ ${t('inv_adjust_down')}`}
          </button>
        ))}
      </div>
      <label className="inv-adj-field">
        <span>{t('inv_adjust_amount')}</span>
        <MoneyInput className="adm-input" value={amount}
          onChange={(next) => { setAmount(next); setError(null); }} />
      </label>
      <label className="inv-adj-field">
        <span>{dir === 'up' ? t('inv_adjust_reason_required') : t('inv_adjust_reason')}</span>
        <textarea className="adm-input" rows={2} maxLength={500} value={reason}
          aria-required={dir === 'up'}
          onChange={(e) => { setReason(e.target.value); setError(null); }} />
      </label>
      {cents > 0 && (
        <p className="inv-adj-preview" aria-live="polite">
          {formatSum(totalCents)} → <strong>{formatSum(nextTotalCents(totalCents, signed))}</strong>
        </p>
      )}
      {error && <p className="inv-adj-error" role="alert">{error}</p>}
      <div className="inv-adj-acts">
        <button type="button" className="adm-btn-ghost" onClick={onClose}>{t('cancel')}</button>
        <button type="button" className="adm-btn-primary"
          disabled={mutation.isPending || cents <= 0 || (dir === 'up' && !reason.trim())}
          onClick={submit}>
          {mutation.isPending ? t('updating') : t('inv_adjust_apply')}
        </button>
      </div>
      <style>{EDITOR_CSS}</style>
    </div>
  );
};

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const EDITOR_CSS = `
  .inv-adj-editor { margin-top: 6px; padding: 12px; border-radius: 10px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 10px 12px;
    border: 1px solid rgba(var(--adm-accent-rgb), 0.45); background: rgba(var(--adm-accent-rgb), 0.06); }
  .inv-adj-dirs { grid-column: 1 / -1; display: flex; gap: 6px; flex-wrap: wrap; }
  .inv-adj-dir { min-height: 40px; padding: 6px 14px; border-radius: 999px; cursor: pointer; font-size: 13px; font-weight: 700;
    color: var(--lx-e2e8f0, #e2e8f0); background: rgba(var(--lx-w, 255,255,255), 0.04); border: 1px solid rgba(var(--lx-w, 255,255,255), 0.14); }
  .inv-adj-dir.is-on { color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.15); border-color: var(--adm-accent); }
  .inv-adj-field { display: grid; gap: 4px; min-width: 0; font-size: 12.5px; color: rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0))); }
  .inv-adj-field .adm-input { width: 100%; box-sizing: border-box; min-height: 40px; font-size: 14px; }
  .inv-adj-field textarea.adm-input { resize: vertical; font-family: inherit; }
  .inv-adj-preview { grid-column: 1 / -1; margin: 0; font-size: 15px; color: var(--lx-e2e8f0, #e2e8f0); }
  .inv-adj-preview strong { color: var(--adm-accent); font-size: 17px; }
  .inv-adj-error { grid-column: 1 / -1; margin: 0; padding: 8px 10px; border-radius: 8px; font-size: 13px; font-weight: 600;
    color: var(--lx-fca5a5, #fca5a5); background: rgba(220,38,38,0.1); border: 1px solid rgba(220,38,38,0.35); }
  .inv-adj-acts { grid-column: 1 / -1; display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
  .inv-adj-acts button { min-height: 40px; }
  @media (max-width: 560px) {
    .inv-adj-editor { grid-template-columns: minmax(0, 1fr); }
    .inv-adj-acts button { flex: 1 1 auto; }
  }
`;
