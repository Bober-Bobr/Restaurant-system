import { useState } from 'react';
import { BookingFunnel } from '../components/bills/BookingFunnel';
import { OfficeBills, useOfficeBills } from '../components/bills/OfficeBills';
import { translate, type Locale } from '../utils/translate';

/** The owner's bookings: how many were begun and how many were made, then every bill. */
export const OwnerBillsPage = ({ locale, focus, onFocus }: {
  locale: Locale;
  focus: string | null;
  onFocus: (id: string | null) => void;
}) => {
  const [restaurantId, setRestaurantId] = useState('');
  const restaurants = useOfficeBills().data?.restaurants ?? [];
  // One bill somebody came for stands alone.
  if (focus) return <OfficeBills locale={locale} focus={focus} onFocusClear={() => onFocus(null)} />;
  return (
    <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      {restaurants.length > 1 && (
        <select className="adm-input" style={{ height: 48, fontSize: 15, maxWidth: 420 }} value={restaurantId}
          aria-label={translate('rep_restaurant', locale)} onChange={(e) => setRestaurantId(e.target.value)}>
          <option value="">{translate('rep_all_restaurants', locale)}</option>
          {restaurants.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      )}
      <BookingFunnel locale={locale} restaurantId={restaurantId || undefined} onOpenBill={onFocus} />
      <h2 className="adm-heading" style={{ margin: 0 }}>{translate('fun_all_bills', locale)}</h2>
      <OfficeBills locale={locale} restaurantId={restaurantId || undefined} />
    </div>
  );
};
