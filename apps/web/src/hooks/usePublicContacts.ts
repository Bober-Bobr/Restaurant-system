import { useEffect, useState } from 'react';
import { publicContacts, type Brand, type PublicContact } from '../services/publicApi';

// usePlatformContacts for a published page: the same answer, without React Query.
export function usePublicContacts(): (brand: Brand) => PublicContact {
  const [all, setAll] = useState<Record<Brand, PublicContact> | null>(null);
  useEffect(() => {
    let live = true;
    publicContacts().then((c) => { if (live) setAll(c); });
    return () => { live = false; };
  }, []);
  return (brand) => all?.[brand] ?? { brand, phone: '', telegram: '', instagram: '' };
}
