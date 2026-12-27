import { useSearchParams } from 'react-router-dom';
import { OfficeBills } from '../components/bills/OfficeBills';
import { useAdminStore } from '../store/admin.store';
import { translate } from '../utils/translate';

/** The ledger's days are the restaurant's, whatever clock this device keeps. */
const ledgerDay = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3_600_000).toISOString().slice(0, 10);

/** The restaurant manager's bills: the invoices their expense ledger is built on. */
export const ManagerBillsPage = () => {
  const { locale } = useAdminStore();
  const [params, setParams] = useSearchParams();
  return (
    <main className="tablet-fade-in" style={{ maxWidth: 1100, margin: '0 auto', padding: '28px 20px', position: 'relative', zIndex: 1 }}>
      <h1 className="adm-title" style={{ marginBottom: 16 }}>{translate('owner_bills', locale)}</h1>
      <OfficeBills locale={locale} focus={params.get('bill')} onFocusClear={() => setParams({}, { replace: true })}
        // A cancelled booking is not in the ledger, so there is no day to open.
        linkOf={(bill) => (bill.status === 'CANCELLED' ? null
          : { to: `/ledger?day=${ledgerDay(bill.eventDate)}`, label: translate('bill_open_ledger', locale) })} />
    </main>
  );
};
