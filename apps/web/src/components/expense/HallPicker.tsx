import { useQuery } from '@tanstack/react-query';
import { expenseService } from '../../services/expense.service';
import type { LedgerHall } from '../../types/domain';
import type { TranslationKey } from '../../utils/translate';

/**
 * Which hall an expense was for, so the owner can see what each hall costs.
 *
 * Shown only where there is a choice: a restaurant with one hall in use never
 * sees it. "Automatic" is worked out by the server (utils/ledgerHalls.ts there)
 * and only named here, so the two cannot disagree.
 */

type TFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

const WHOLE_RESTAURANT = 'ALL';
export const HALL_W = 176;

/** The restaurant's halls, and whether there are several to tell apart. */
export function useLedgerHalls() {
  const { data: halls = [] } = useQuery({
    queryKey: ['expense-halls'], queryFn: () => expenseService.listHalls(), staleTime: 5 * 60_000,
  });
  return { halls, many: halls.filter((one) => one.isActive).length > 1 };
}

/** Both sections may have a "Main hall"; then the name alone does not say which. */
const nameOf = (hall: LedgerHall, halls: LedgerHall[], t: TFn) =>
  halls.some((one) => one.id !== hall.id && one.name === hall.name) && hall.section === 'SMALL_BANQUET'
    ? `${hall.name} (${t('rep_section_small')})` : hall.name;

export const HallPicker = ({ value, auto, onChange, t, width = HALL_W, height = 38 }: {
  value: string | null | undefined;
  /** The hall "automatic" means here, or null when several were working. */
  auto: string | null | undefined;
  onChange: (hall: string | null) => void;
  t: TFn; width?: number | string; height?: number;
}) => {
  const { halls, many } = useLedgerHalls();
  if (!many) return null;
  const autoHall = halls.find((one) => one.id === auto);
  const gone = !!value && value !== WHOLE_RESTAURANT && !halls.some((one) => one.id === value);
  return (
    <select className="adm-input" aria-label={t('ledger_hall')} value={gone ? '' : value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      style={{
        width, height, padding: '0 10px', background: 'rgba(var(--adm-bg-rgb),0.78)', textOverflow: 'ellipsis',
        borderColor: !value && !autoHall ? 'rgba(251,191,36,0.6)' : 'rgba(var(--adm-accent-rgb),0.3)',
      }}>
      <option value="">
        {autoHall ? t('ledger_hall_auto', { hall: nameOf(autoHall, halls, t) }) : t('ledger_hall_unset')}
      </option>
      {halls.filter((one) => one.isActive || one.id === value).map((one) => (
        <option key={one.id} value={one.id}>{nameOf(one, halls, t)}</option>
      ))}
      <option value={WHOLE_RESTAURANT}>{t('ledger_hall_whole')}</option>
    </select>
  );
};
