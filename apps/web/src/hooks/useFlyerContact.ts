import { findVcContact } from '../blocks/BlockRenderer';
import type { Block } from '../blocks/types';
import { usePublicContacts } from './usePublicContacts';

// Separate from usePlatformContacts because this half needs the block renderer,
// and the marketing page, which only wants a phone number, was downloading it.

// A flyer shows the global v-connect details unless it carries its own
// vccontact block, which overrides them for that page only.
export function useFlyerContact(blocks: Block[] | undefined): { phone: string; telegram: string; instagram: string } {
  // Without React Query: this also runs on the published flyer, which has none.
  const contactFor = usePublicContacts();
  const global = contactFor('vconnect');
  const override = findVcContact(blocks ?? []);
  // An override only counts when it actually carries a value — an empty block
  // must not blank out the global details.
  if (override && (override.phone.trim() || override.telegram.trim() || override.instagram.trim())) return override;
  return { phone: global.phone, telegram: global.telegram, instagram: global.instagram };
}
