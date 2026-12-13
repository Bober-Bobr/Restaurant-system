import { PublicInvitationPage } from './PublicInvitationPage';
import { mountPublished } from '../publishedMount';
import { publishedPage } from '../utils/published';

// ── event.v-menu.uz/<name>, as a root of its own ────────────────────────────
// A flyer used to open inside the whole v-menu app (every admin page, the
// three-language dictionary, the router, React Query, the admin stylesheet).
// main.tsx now hands a recognised flyer to this module, which mounts the page
// with React alone; index.html preloads its files and has already asked for
// its data. The same arrangement as the NFC plaque (vconnect/PlaqueRoot.tsx).
export function mount(): void {
  mountPublished(<PublicInvitationPage slug={publishedPage()?.slug ?? ''} />);
}
