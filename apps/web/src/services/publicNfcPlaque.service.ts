import type { NfcPlaque } from './nfcPlaque.service';
import { getPublic } from './publicApi';

// Plain fetch, not axios: this is the only request the page behind an NFC tag
// makes, and axios would be ~14 kB on that page for one GET.
export const publicNfcPlaqueService = {
  bySlug: (slug: string): Promise<NfcPlaque> => getPublic<NfcPlaque>(`/public/nfc-plaques/${encodeURIComponent(slug)}`),
};
