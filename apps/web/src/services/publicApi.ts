// ── The requests a PUBLISHED page makes, with fetch ──────────────────────────
// A plaque, a flyer and an invitation each read one record and may post one
// reply. The admin services they used to call bring axios and the signed-in
// HTTP client (auth store, refresh queue) with them; on the page that has to
// be fastest, that was weight for nothing. Same endpoints, same bodies.
import { PublishedError } from '../utils/published';

export const apiRoot = (): string =>
  ((import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:4000/api').replace(/\/$/, '');

export async function getPublic<T>(path: string): Promise<T> {
  const res = await fetch(`${apiRoot()}${path}`, { credentials: 'omit' });
  if (!res.ok) throw new PublishedError(res.status);
  return res.json() as Promise<T>;
}

export async function postPublic(path: string, body: unknown): Promise<void> {
  const res = await fetch(`${apiRoot()}${path}`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new PublishedError(res.status);
}

export type Brand = 'vconnect' | 'vinvite';
export type PublicContact = { brand: Brand; phone: string; telegram: string; instagram: string };

let contacts: Promise<Record<Brand, PublicContact>> | null = null;

/** The studio's contact details, asked for once per page. Never fails: no contacts is a valid answer. */
export function publicContacts(): Promise<Record<Brand, PublicContact>> {
  if (!contacts) {
    contacts = (async () => {
      const out: Record<Brand, PublicContact> = {
        vconnect: { brand: 'vconnect', phone: '', telegram: '', instagram: '' },
        vinvite: { brand: 'vinvite', phone: '', telegram: '', instagram: '' },
      };
      try {
        for (const row of await getPublic<PublicContact[]>('/public/platform-contacts')) {
          if (row && (row.brand === 'vconnect' || row.brand === 'vinvite')) out[row.brand] = row;
        }
      } catch { /* the page simply shows no contacts */ }
      return out;
    })();
  }
  return contacts;
}
