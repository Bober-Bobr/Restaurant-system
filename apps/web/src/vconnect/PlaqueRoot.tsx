import { PublicPlaquePage } from './PublicPlaquePage';
import { mountPublished } from '../publishedMount';
import { publishedPage } from '../utils/published';

// ── v-connect.uz/<slug>, as a root of its own ───────────────────────────────
// The page behind an NFC tag used to arrive inside the v-menu app — every admin
// page, the whole three-language dictionary, the router, React Query and the
// admin stylesheet — which a phone had to download AND parse before drawing a
// plaque. main.tsx now hands a recognised plaque to this module, which mounts
// the page with React alone (publishedMount.tsx), and index.html preloads
// exactly these files (vite.config.ts, preloadRoot), so nothing waits on a
// second round trip.
export function mount(): void {
  mountPublished(<PublicPlaquePage slug={publishedPage()?.slug ?? ''} />);
}
