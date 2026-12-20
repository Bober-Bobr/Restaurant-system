import { OwnerReportsPage } from '../pages/OwnerReportsPage';
import { useT } from './strings';

/** The owner's Reports page as it is; the server gives this role every restaurant. */
export default function ReportsPage() {
  return <OwnerReportsPage locale={useT().locale} />;
}
