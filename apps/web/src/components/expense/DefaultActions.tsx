import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { expenseService } from '../../services/expense.service';
import type { DayEvent } from '../../types/domain';
import { isUnfilled, linesOf } from '../../utils/defaultExpenses';
import type { TranslationKey } from '../../utils/translate';

type TFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

export const DEFAULTS_KEY = ['expense-defaults'];
export const useExpenseDefaults = () => useQuery({
  queryKey: DEFAULTS_KEY, queryFn: () => expenseService.listDefaults(), staleTime: 60_000,
});

/**
 * The buttons over a department's expenses: empty them, fill them from the
 * default, or make what is typed here the default.
 *
 * "Apply default" is offered only while nothing is spent, because it would
 * otherwise have to throw away figures somebody typed. The server says the same.
 */
export const DefaultActions = ({ event, department, spentText, t, onChanged }: {
  event: DayEvent; department: string; spentText: string; t: TFn; onChanged: () => void;
}) => {
  const queryClient = useQueryClient();
  const { data: defaults = [], isSuccess } = useExpenseDefaults();
  const saved = defaults.find((one) => one.type === event.type);
  const lines = linesOf(event);
  const unfilled = isUnfilled(event);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  const run = useMutation({
    mutationFn: async (what: 'clear' | 'apply' | 'save') => {
      if (what === 'clear') return void await expenseService.clearExpenses(event.id);
      if (what === 'apply') return void await expenseService.applyDefaults(event.id);
      await expenseService.saveDefault(event.type, lines);
    },
    onMutate: () => setSaid(null),
    onSuccess: async (_data, what) => {
      if (what === 'save') await queryClient.invalidateQueries({ queryKey: DEFAULTS_KEY });
      setSaid({ ok: true, text: t(what === 'clear' ? 'def_cleared' : what === 'apply' ? 'def_applied' : 'def_saved', { department }) });
      onChanged();
    },
    onError: () => setSaid({ ok: false, text: t('something_went_wrong') }),
  });

  const clear = () => { if (window.confirm(t('def_clear_confirm', { department, amount: spentText }))) run.mutate('clear'); };
  const save = () => { if (!saved || window.confirm(t('def_replace_confirm', { department }))) run.mutate('save'); };

  return (
    <div className="led-def">
      <div className="led-def-acts">
        {saved && unfilled && (
          <button type="button" className="adm-btn-primary" disabled={run.isPending} onClick={() => run.mutate('apply')}>
            {t('def_apply')}
          </button>
        )}
        {!unfilled && (
          <button type="button" className="adm-btn-ghost" disabled={run.isPending} onClick={save}>{t('def_save_as')}</button>
        )}
        {lines.length > 0 && (
          <button type="button" className="adm-btn-danger" disabled={run.isPending} onClick={clear}>{t('def_clear')}</button>
        )}
        {saved && <Link className="led-link" to={`/defaults?type=${event.type}`}>{t('def_edit')}</Link>}
      </div>
      {isSuccess && !saved && (
        <p className="led-note">
          {t('def_none_hint')} <Link className="led-link" to={`/defaults?type=${event.type}`}>{t('def_set_up')}</Link>
        </p>
      )}
      {said && <p className={`led-said${said.ok ? '' : ' is-bad'}`} role="status">{said.text}</p>}
    </div>
  );
};
