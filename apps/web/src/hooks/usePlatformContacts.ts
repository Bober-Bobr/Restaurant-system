import { useQuery } from '@tanstack/react-query';
import { fetchPlatformContacts, type Brand, type PlatformContact } from '../services/platformContact.service';

const EMPTY: PlatformContact = { brand: 'vconnect', phone: '', telegram: '', instagram: '' };

// The studio's contact details, shared by every published page. Cached for the
// session — they change about once a year, and a published invitation should
// not spend a request on them per render.
export function usePlatformContacts() {
  const { data } = useQuery({
    queryKey: ['platform-contacts'],
    queryFn: fetchPlatformContacts,
    staleTime: 10 * 60_000,
  });
  return (brand: Brand): PlatformContact => data?.[brand] ?? { ...EMPTY, brand };
}
