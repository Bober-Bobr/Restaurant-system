import { useQuery, useQueryClient } from '@tanstack/react-query';
import { billActions, billService } from '../../services/bill.service';
import type { Locale } from '../../utils/translate';
import { BILLS_REFRESH_MS, BillsBoard } from './BillsBoard';
import type { Bill } from './billsModel';

/** Every restaurant the owner or the manager answers for, both sections. */
export const useOfficeBills = () => useQuery({
  queryKey: ['bills'], queryFn: () => billService.list(), refetchInterval: BILLS_REFRESH_MS,
});

export const OfficeBills = ({ restaurantId, focus, onFocusClear, linkOf, locale }: {
  restaurantId?: string;
  focus?: string | null;
  onFocusClear?: () => void;
  linkOf?: (bill: Bill) => { to: string; label: string } | null;
  locale: Locale;
}) => {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useOfficeBills();
  return (
    <BillsBoard bills={data?.bills ?? []} restaurants={restaurantId ? [] : data?.restaurants} restaurantId={restaurantId}
      isLoading={isLoading} isError={isError} actions={billActions}
      // The ledger and every report are built from these same invoices.
      onChanged={() => void queryClient.invalidateQueries()}
      focus={focus} onFocusClear={onFocusClear} linkOf={linkOf} locale={locale} />
  );
};
