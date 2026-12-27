import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { BILLS_REFRESH_MS, BillsBoard } from '../components/bills/BillsBoard';
import type { BillActions } from '../components/bills/billsModel';
import { useRestaurantBranding } from '../hooks/useRestaurantBranding';
import { eventService } from '../services/event.service';
import { hallService } from '../services/hall.service';
import { menuService } from '../services/menu.service';
import { tableCategoryService } from '../services/tableCategory.service';
import { useAdminStore } from '../store/admin.store';
import { useAuthStore } from '../store/auth.store';
import type { Event } from '../types/domain';
import { eventsPath } from '../utils/eventsPath';
import { menuScopeOfRole } from '../utils/menuScope';
import { translate } from '../utils/translate';

/**
 * Bills of the admin and of the Small Banquets supervisor: their own section of
 * their own restaurant, read from the same /events their other pages show. The
 * owner and the restaurant manager have the same page over /bills (OfficeBills).
 */
export const AdminInvoicesPage = () => {
  const queryClient = useQueryClient();
  const { locale } = useAdminStore();
  const role = useAuthStore((s) => s.role);
  const [params, setParams] = useSearchParams();
  const { name: restaurantName, logoUrl: restaurantLogoUrl } = useRestaurantBranding();
  const events = useQuery<Event[]>({ queryKey: ['events'], queryFn: () => eventService.list(), refetchInterval: BILLS_REFRESH_MS });

  const actions: BillActions = {
    addPayment: (event, amountCents) => eventService.addPayment(event.id, amountCents),
    removePayment: (event, paymentId) => eventService.removePayment(event.id, paymentId),
    addAdjustment: (event, amountCents, comment) => eventService.addAdjustment(event.id, amountCents, comment),
    setDeadline: (event, iso) => eventService.setDebtDeadline(event.id, iso),
    close: (event) => eventService.update(event.id, { status: 'COMPLETED' }),
    activity: (event) => eventService.activity(event.id),
    printData: async (event) => {
      const scope = menuScopeOfRole(role) ?? 'banquet';
      const [menuItems, tableCategories, halls, activity] = await Promise.all([
        queryClient.fetchQuery({ queryKey: ['menuItems', scope], queryFn: () => menuService.list(scope), staleTime: 60_000 }),
        queryClient.fetchQuery({ queryKey: ['tableCategories'], queryFn: () => tableCategoryService.list(), staleTime: 60_000 }),
        queryClient.fetchQuery({ queryKey: ['halls'], queryFn: () => hallService.list(), staleTime: 60_000 }),
        // Who created and changed it. The document is still worth having without.
        eventService.activity(event.id).catch(() => null),
      ]);
      return { event, menuItems, tableCategories, halls, activity, restaurantName, restaurantLogoUrl };
    },
  };

  return (
    <main className="tablet-fade-in" style={{ maxWidth: 1100, margin: '0 auto', padding: '28px 20px', position: 'relative', zIndex: 1 }}>
      <h1 className="adm-title" style={{ marginBottom: 16 }}>{translate('invoices', locale)}</h1>
      <BillsBoard bills={events.data ?? []} isLoading={events.isLoading} isError={events.isError}
        actions={actions} onChanged={() => void queryClient.invalidateQueries({ queryKey: ['events'] })}
        focus={params.get('bill')} onFocusClear={() => setParams({}, { replace: true })}
        linkOf={(event) => ({ to: `${eventsPath(role)}?editEventId=${event.id}`, label: translate('bill_open_booking', locale) })}
        locale={locale} />
    </main>
  );
};
