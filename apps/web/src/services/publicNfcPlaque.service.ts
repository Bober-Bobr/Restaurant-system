import type { NfcPlaque } from './nfcPlaque.service';
import { PublishedError } from '../utils/published';

const publicPlaqueUrl = (slug: string): string => {
  const apiRoot = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api').replace(/\/$/, '');
  return `${apiRoot}/public/nfc-plaques/${encodeURIComponent(slug)}`;
};

// Plain fetch, not axios: this is the only request the page behind an NFC tag
// makes, and axios would be ~14 kB on that page for one GET.
export const publicNfcPlaqueService = {
  async bySlug(slug: string): Promise<NfcPlaque> {
    const res = await fetch(publicPlaqueUrl(slug), { credentials: 'omit' });
    if (!res.ok) throw new PublishedError(res.status);
    return res.json() as Promise<NfcPlaque>;
  },
};
